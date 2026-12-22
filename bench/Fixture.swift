import Cocoa
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let window = NSWindow(contentRect: NSRect(x: 80, y: 80, width: 360, height: 144), styleMask: [.titled, .closable], backing: .buffered, defer: false)
window.title = "Flow Bench"
let field = NSTextField(string: "Ready")
field.frame = NSRect(x: 22, y: 26, width: 300, height: 28)
let label = NSTextField(labelWithString: "Count 0")
label.frame = NSRect(x: 166, y: 88, width: 150, height: 22)
class Counter: NSObject {
    var count = 0
    @objc func add(_ sender: Any?) {
        count += 1
        label.stringValue = "Count \(count)"
    }
}
let target = Counter()
let button = NSButton(title: "Increment", target: target, action: #selector(Counter.add(_:)))
button.frame = NSRect(x: 18, y: 79, width: 128, height: 36)
for view in [button, label, field] { window.contentView?.addSubview(view) }
window.orderFrontRegardless()
DispatchQueue.main.asyncAfter(deadline: .now() + 150) { app.terminate(nil) }
app.run()
