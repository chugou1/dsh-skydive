import AppKit
import AVFoundation
import Speech

// Only confirmed text crosses the inherited pipe. Partial recognition results
// stay in this process. No audio files, listening sockets or background recorder.
func send(_ event: [String: String]) {
    guard let bytes = try? JSONSerialization.data(withJSONObject: event) else { return }
    FileHandle.standardOutput.write(bytes + Data([10]))
}

final class Panel: NSObject, NSWindowDelegate {
    let window = NSPanel(contentRect: NSRect(x: 0, y: 0, width: 540, height: 324),
                         styleMask: [.titled, .closable], backing: .buffered, defer: false)
    let draft = NSTextField()
    let receipt = NSTextField()
    let record = NSButton()
    let submit = NSButton()
    let close = NSButton()
    let speech = NSButton(checkboxWithTitle: "播报结果", target: nil, action: nil)
    let message = NSTextField(wrappingLabelWithString: "")
    let language = NSPopUpButton()
    let speaker = AVSpeechSynthesizer()
    var engine: AVAudioEngine?
    var stream: Transcriber?
    var draining = false
    var generation = 0
    var listening = false
    var busy = false
    var turns = 0
    var live = false

    func show(_ info: [String: String]) {
        live = info["mode"] == "background"
        window.title = "DSH Skydive  ·  " + (live ? "后台操作" : "仅预览")
        window.delegate = self
        window.isReleasedWhenClosed = false
        window.hidesOnDeactivate = false
        window.level = .floating
        let target = NSTextField(labelWithString: (info["app"] ?? "") + "   /   窗口 " + (info["windowId"] ?? ""))
        target.font = .boldSystemFont(ofSize: 15)
        target.lineBreakMode = .byTruncatingMiddle
        let note = NSTextField(wrappingLabelWithString: "录音仅在本机识别。确认后，指令和窗口内容可能发送给 DSH 模型。\n本次最多 6 条指令，限时 120 秒。操作生效后无法自动撤销。")
        note.textColor = .secondaryLabelColor
        language.addItems(withTitles: ["普通话", "English"])
        draft.placeholderString = "说话或键入指令，例如「把名称改为松树，然后保存」"
        receipt.placeholderString = "可选，完成后独有的提示文字，例如「更改已保存」"
        for field in [draft, receipt] {
            field.isEnabled = true
            field.cell?.isScrollable = true
            field.usesSingleLineMode = true
        }
        for (button, action) in [(record, #selector(toggle)), (submit, #selector(confirm)), (close, #selector(finish))] {
            button.bezelStyle = .rounded
            button.target = self
            button.action = action
        }
        close.keyEquivalent = "\u{1b}"
        func place(_ view: NSView, _ x: Int, _ y: Int, _ width: Int, _ height: Int) {
            view.frame = NSRect(x: x, y: y, width: width, height: height)
            window.contentView?.addSubview(view)
        }
        place(target, 20, 281, 500, 23)
        place(note, 20, 225, 500, 48)
        place(language, 16, 185, 108, 32)
        place(record, 130, 184, 170, 34)
        place(speech, 400, 188, 120, 28)
        place(draft, 20, 148, 500, 26)
        place(receipt, 20, 112, 500, 26)
        place(message, 20, 57, 500, 43)
        place(submit, 246, 15, 140, 34)
        place(close, 390, 15, 135, 34)
        update("麦克风已关闭。请先核对目标窗口和识别文字。")
        window.center()
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    func update(_ text: String) {
        message.stringValue = text
        draft.isEnabled = !busy && !listening && turns < 6
        receipt.isEnabled = draft.isEnabled
        submit.isEnabled = draft.isEnabled
        submit.title = live ? "确认并执行" : "确认并预览"
        record.title = listening ? "结束录音" : (busy ? "监听「停止」" : "开始说话")
        record.isEnabled = !draining && (turns < 6 || busy)
        language.isEnabled = !listening
        close.title = busy ? "停止操作 (Esc)" : "结束会话 (Esc)"
    }

    func disconnect() {
        if let audio = engine {
            audio.stop()
            audio.inputNode.removeTap(onBus: 0)
        }
        engine = nil
    }

    func silence() {
        generation += 1
        listening = false
        draining = false
        disconnect()
        stream?.cancel()
        stream = nil
    }

    func stopRecording(_ text: String) {
        silence()
        update(text)
    }

    func drain() {
        guard !draining else { return }
        disconnect()
        guard let current = stream else { stopRecording("已取消录音。"); return }
        draining = true
        update("正在完成本机识别…")
        let id = generation
        Task { @MainActor in
            do {
                try await current.finish()
                guard self.generation == id else { return }
                self.stream = nil
                self.stopRecording("录音已结束。请核对同音字、数字和目标字段。")
            } catch {
                if self.generation == id { self.stopRecording("识别中断，请检查草稿或键入指令。") }
            }
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
            if self.generation == id { self.stopRecording("识别超时，请核对未完成的草稿。") }
        }
    }

    @objc func toggle() {
        if listening { drain(); return }
        speaker.stopSpeaking(at: .immediate)
        let code = language.indexOfSelectedItem == 0 ? "zh-CN" : "en-US"
        listening = true
        update("检查本机语言模型与麦克风权限…")
        let id = generation
        Task { @MainActor in
            let module = await Transcriber.installed(code)
            guard self.generation == id else { return }
            guard let module else {
                self.stopRecording("当前语言缺少本机模型。请切换语言或键入文字。")
                return
            }
            let granted = await AVCaptureDevice.requestAccess(for: .audio)
            guard self.generation == id else { return }
            guard granted else { self.stopRecording("未获麦克风权限，可键入文字。"); return }
            await self.listen(module, id)
        }
    }

    @MainActor func listen(_ module: any SpeechModule, _ id: Int) async {
        let audio = AVAudioEngine()
        let input = audio.inputNode
        let format = input.outputFormat(forBus: 0)
        guard format.channelCount > 0, format.sampleRate > 0 else {
            stopRecording("没有可用的音频输入设备。")
            return
        }
        let failed = {
            DispatchQueue.main.async {
                if self.generation == id { self.stopRecording("识别中断，请检查草稿或键入指令。") }
            }
        }
        do {
            let session = try await Transcriber(module: module, format: format, onText: { text in
                DispatchQueue.main.async {
                    guard self.generation == id else { return }
                    if self.busy {
                        if text.contains("停止") || text.lowercased().contains("stop") { self.finish() }
                    } else {
                        self.draft.stringValue = text
                    }
                }
            }, onError: failed)
            guard generation == id else { session.cancel(); return }
            stream = session
            engine = audio
            if !busy { draft.stringValue = "" }
            input.installTap(onBus: 0, bufferSize: 1024, format: format) { data, _ in
                do { try session.append(data) } catch { failed() }
            }
            try audio.start()
        } catch {
            if generation == id { stopRecording("无法启动本机识别，请检查麦克风或键入指令。") }
            return
        }
        update(busy ? "正在监听「停止」或 Stop，也可以按 Esc。" : "正在本机识别，最长 25 秒。说完请结束录音并核对。")
        DispatchQueue.main.asyncAfter(deadline: .now() + 25) {
            if self.generation == id { self.drain() }
        }
    }

    @objc func confirm() {
        let goal = draft.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        let until = receipt.stringValue.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !listening, !busy, turns < 6 else { return }
        guard !goal.isEmpty, goal.utf16.count <= 2048, until.utf16.count <= 2048 else {
            update("请输入指令。每项最多 2048 个字符。")
            return
        }
        turns += 1
        busy = true
        update("已交给 DSH。请留意 DSH 的权限请求。")
        send(["event": "confirm", "goal": goal, "until": until])
    }

    func answered(_ text: String) {
        silence()
        busy = false
        draft.stringValue = ""
        receipt.stringValue = ""
        update(text + (turns < 6 ? "  可继续或结束会话。" : "  请结束会话。"))
        if speech.state == .on {
            let phrase = AVSpeechUtterance(string: text)
            phrase.voice = AVSpeechSynthesisVoice(language: "zh-CN")
            speaker.speak(phrase)
        }
    }

    @objc func finish() {
        silence()
        speaker.stopSpeaking(at: .immediate)
        send(["event": busy ? "stop" : "finish"])
        NSApp.terminate(nil)
    }

    func windowShouldClose(_ sender: NSWindow) -> Bool { finish(); return false }
}

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let panel = Panel()
DispatchQueue.global().async {
    while let line = readLine(), let data = line.data(using: .utf8),
          let packet = (try? JSONSerialization.jsonObject(with: data)) as? [String: String] {
        DispatchQueue.main.async {
            if let text = packet["result"] { panel.answered(text) }
            else { panel.show(packet); send(["event": "ready"]) }
        }
    }
    DispatchQueue.main.async { panel.silence(); app.terminate(nil) }
}
app.run()
