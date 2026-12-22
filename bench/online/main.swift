import Cocoa

// A disposable local app. Only the fixture and the scorer see its state file.
struct Trial: Decodable {
    let nonce: String
    let alternate: Bool
    let task: String
    let title: String
    let owner: String
    let query: String
    let reference: String
}

let folder = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let window = NSWindow(contentRect: NSRect(x: 64, y: 96, width: 470, height: 282),
                      styleMask: [.titled], backing: .buffered, defer: false)
window.title = "Desk Tasks"
let titleField = NSTextField()
let ownerField = NSTextField()
let note = NSTextField(labelWithString: "")
let heading = NSTextField(labelWithString: "")
let mail = NSButton(checkboxWithTitle: "Email alerts", target: nil, action: nil)
let sound = NSButton(checkboxWithTitle: "Sound", target: nil, action: nil)
let compact = NSButton(checkboxWithTitle: "Compact layout", target: nil, action: nil)

final class Desk: NSObject {
    var trial: Trial!
    var events: [String] = []
    var attempts = 0
    var mistakes = 0
    var success = false
    var controls: [NSButton] = []
    var last = ""
    var firstChange: Int64?
    var firstSuccess: Int64?

    func place(_ view: NSView, _ x: Int, _ y: Int, _ width: Int) {
        view.frame = NSRect(x: x, y: y, width: width, height: 30)
        window.contentView!.addSubview(view)
    }
    func field(_ input: NSTextField, _ name: String, _ y: Int) {
        place(NSTextField(labelWithString: name), 24, y - 5, 120)
        input.placeholderString = name
        input.setAccessibilityLabel(name)
        input.stringValue = ""
        place(input, 152, y, 282)
    }
    func button(_ name: String, _ y: Int, _ x: Int = 20) {
        let b = NSButton(title: name, target: self, action: #selector(action(_:)))
        controls.append(b)
        place(b, x, y, 208)
    }
    func reset(_ spec: Trial) {
        trial = spec
        window.makeFirstResponder(nil)
        window.contentView!.subviews.forEach { $0.removeFromSuperview() }
        controls = []
        events = []
        firstChange = nil
        firstSuccess = nil
        attempts = 0
        mistakes = 0
        success = false
        heading.stringValue = ["form": "Edit draft", "prefs": "Preferences", "keep": "Preferences", "review": "Review desk",
                               "lookup": "Local catalog", "route": "Transfer desk"][spec.task]!
        note.stringValue = "Ready"
        place(heading, 24, 233, 420)
        place(note, 24, 8, 418)
        switch spec.task {
        case "form":
            field(titleField, "Title", 192)
            field(ownerField, "Owner", 145)
            button("Save draft", 58)
        case "prefs", "keep":
            mail.state = spec.task == "keep" && spec.alternate ? .off : .on
            sound.state = spec.task == "keep" && !spec.alternate ? .on : .off
            compact.state = .on
            for (i, b) in [mail, sound, compact].enumerated() {
                b.target = self
                b.action = #selector(action(_:))
                place(b, 24, 196 - 42 * i, 310)
            }
            button("Apply", 58)
        case "lookup":
            field(titleField, "SKU", 192)
            button("Search", 145)
        default:
            button("Show reference", 190)
        }
        window.orderFrontRegardless()
        publish()
    }
    func check(_ valid: Bool, _ receipt: String) {
        attempts += 1
        if !valid || success { mistakes += 1 }
        success = valid
        note.stringValue = valid ? receipt : "Check the fields and try again"
    }
    @objc func action(_ b: NSButton) {
        events.append(b.title)
        switch b.title {
        case "Save draft":
            check(titleField.stringValue == trial.title && ownerField.stringValue == trial.owner, "Draft saved")
        case "Apply":
            check(mail.state == .off && sound.state == .on && compact.state == .on, "Preferences applied")
        case "Search":
            if titleField.stringValue == trial.query {
                b.isEnabled = false
                button("Pick " + trial.query + "-A", 78)
                button("Pick " + trial.query + "-B", 78, 236)
                note.stringValue = "Two matches"
            } else {
                mistakes += 1
                note.stringValue = "No matches"
            }
        case "Show reference":
            b.isEnabled = false
            heading.stringValue = "Current reference " + trial.reference
            field(ownerField, "Reference", 130)
            if trial.task == "review" {
                let old = "Previous " + String(trial.reference.dropLast()) + "X"
                let fresh = "Current " + trial.reference
                heading.stringValue = (trial.alternate ? [fresh, old] : [old, fresh]).joined(separator: "   /   ")
                button(trial.alternate ? "Record" : "Record copy", 58)
                button(trial.alternate ? "Record copy" : "Record", 58, 236)
            } else {
                button("Record", 58)
            }
        case "Record copy":
            check(false, "")
        case "Record":
            check(ownerField.stringValue == trial.reference, "Reference recorded")
        case "Email alerts", "Sound", "Compact layout":
            if b === compact || (b === mail && mail.state != .off) || (b === sound && sound.state != .on) {
                mistakes += 1
            }
        default:
            check(b.title == "Pick " + trial.query + "-B" && titleField.stringValue == trial.query, "Item selected")
        }
        publish()
    }
    func publish() {
        guard let t = trial else { return }
        let correct: Bool
        switch t.task {
        case "form": correct = titleField.stringValue == t.title && ownerField.stringValue == t.owner
        case "prefs", "keep": correct = mail.state == .off && sound.state == .on && compact.state == .on
        case "lookup": correct = titleField.stringValue == t.query && events.last == "Pick " + t.query + "-B"
        default: correct = ownerField.stringValue == t.reference
        }
        // Use the same clock for all clients, independent of tool dispatch.
        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let edited = [titleField, ownerField].contains { $0.superview != nil && !$0.stringValue.isEmpty }
        if firstChange == nil && (!events.isEmpty || edited) { firstChange = now }
        if firstSuccess == nil && correct && success { firstSuccess = now }
        let fingerprint = "\(t.nonce)-\(attempts)-\(mistakes)-\(success)-\(correct)-\(events.count)-\(firstChange != nil)"
        guard fingerprint != last else { return }
        var report: [String: Any] = ["nonce": t.nonce, "correct": correct && success,
                                      "attempts": attempts, "mistakes": mistakes, "events": events.count]
        if let firstChange { report["firstChange"] = firstChange }
        if let firstSuccess { report["firstSuccess"] = firstSuccess }
        do {
            try JSONSerialization.data(withJSONObject: report).write(to: folder.appendingPathComponent("state.json"), options: .atomic)
            last = fingerprint
        } catch { app.terminate(nil) }
    }
    func tick() {
        if let data = try? Data(contentsOf: folder.appendingPathComponent("trial.json")),
           let spec = try? JSONDecoder().decode(Trial.self, from: data), spec.nonce != trial?.nonce { reset(spec) }
        publish()
    }
}
let desk = Desk()
Timer.scheduledTimer(withTimeInterval: 0.03, repeats: true) { _ in desk.tick() }
app.run()
