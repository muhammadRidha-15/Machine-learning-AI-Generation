# Project close guard

Project close requests are best effort. The application can protect Tauri window-close, application quit, and tray quit requests that reach its event loop. Forced process termination, crashes, power loss, and OS shutdown may bypass the guard; they must never be presented as a successful save.
