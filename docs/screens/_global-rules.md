# Rules on every screen

> Extract of `ref/ShyPy PRD.md` section 2. Generated — do not edit.

### Rules on every screen

- **Loading:** show skeleton placeholders, not a full-screen spinner. Show a retry state after 10 seconds.
- **Offline:** show a banner reading “No connection”. Cached content stays readable, and actions that need the network are disabled.
- **Empty:** explain why the screen is empty and offer one next action.
- **Active call:** a mini call bar sits above the tab bar on every screen. Tapping it returns to the call.
- **Report and Block:** two separate, clearly labelled actions wherever another user’s content appears.
- **Blocked users:** neither person can see, message, call or find the other. In a shared club each sees the other’s messages hidden.
- **Limits and prices:** every number in this document is a remote-config default, so it can change without an app release.
- **Accessibility:** support screen readers, dynamic text up to 200%, 44 pt touch targets and AA contrast. Never use colour as the only signal.
- **Theme and language:** light and dark at launch. All text comes from string files, in English and Hindi. Layouts must fit longer Hindi text, and right-to-left for Urdu later.
