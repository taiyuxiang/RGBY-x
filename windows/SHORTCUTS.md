# Windows shortcuts

Run the included desktop launcher from the **extracted** package, not inside a ZIP. Node.js 22+ is required for this launcher. No background installation is needed.

Use the Start menu's **Open file location** for your Node installation to find the exact path of node.exe. Create a normal Windows shortcut with the quoted executable path, then the quoted absolute path of windows/desktop.mjs and the desired arguments. For example:

    "C:\Program Files\nodejs\node.exe" "C:\Themes\RGBY-Codex\windows\desktop.mjs" Codex --current
    "C:\Program Files\nodejs\node.exe" "C:\Themes\RGBY-Claude\windows\desktop.mjs" Claude --current

Choose the shortcut's name and **Properties → Change Icon** to use a local .ico file you own. Pin that shortcut if desired. The package never modifies an existing Start menu or taskbar shortcut. Original client icons and third-party executables are not redistributed.

With no flags the launcher requests the normal registered application. Use --current for the 1.4 layout. With --theme it loads the standard snippet when the app supports a private child pipe. --personal uses the personal preset (see each client guide). --services also opens the optional session-pairing dialog. Use --check to validate the registration and requested assets without opening a window. Do not run elevated or close a client with unsaved work. If your build does not allow the theme channel, use the documented CSS or manual snippet path. Never disable a security feature or enable a network debugging port.

## Optional Sogou Pinyin setting

Run **node windows/desktop.mjs Sogou --check** first. **node windows/desktop.mjs Sogou** opens only the installed, signed settings program. It never types, edits a registry value, or installs a global keyboard hook.

On Sogou Pinyin 16.11 for Windows: 快捷键 → 打字时开启常用服务 → 辅助输入快捷键 → 工具箱. Select the box labelled 分号, press Backspace and confirm that it says <无>. To restore it, select that box and press semicolon. Do not disable the other shortcuts. This is a system-wide input method preference, independent of the theme.
