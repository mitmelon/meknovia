# Settings and account security

Settings are in a tabbed page, like a system preferences app. The search box filters the tabs.

## Account

![Account settings](../assets/screens/40-settings-account.webp)

Your display name, country (two letters), currency (three letters), experience level, how detailed explanations should be, and interests. Your **email** is shown and used to sign in; changing it isn't available yet. If email is set up on the server you also see whether your address is confirmed, and can send a confirmation link.

## Appearance

![Appearance settings](../assets/screens/40-settings-appearance.webp)

**Theme:** light, dark, or follow the system. For the code editor: font size, a minimap and wrapping of long lines. Animations are kept short and follow your operating system's *reduce motion* setting automatically.

## Security

![Security settings](../assets/screens/40-settings-security.webp)

- **Change password.** It signs out your other devices.
- **Two-factor authentication.** Set up with any authenticator app (an app that makes 6-digit codes). You are shown **10 recovery codes** once: save them. Each works once if you lose the app. Turning it off needs your password and a current code; making new recovery codes needs a current code.
- **Active sessions.** See how many devices are signed in, and **Sign out other devices**.
- **Recent activity.** A log of sign-ins, failed sign-ins, password changes, two-factor changes and so on, with the device and time. It is kept for about 13 months. It never contains passwords or keys.

### Forgot your password?

If the server has email set up, the sign-in page has **Forgot password?**. It sends a link that works **once** and lasts **30 minutes**. Asking never reveals whether an address has an account. Using the link signs you out everywhere. If email isn't set up the page doesn't offer it, and you need the server's administrator.

Passwords are at least 8 characters when you register; a new password set from a reset link must be at least 10.

## AI providers & keys

![AI providers and keys](../assets/screens/40-settings-providers.webp)

Add your **own** API key for any provider. It overrides the server's key **for you only**, and you pay your provider directly. Keys are encrypted at rest, never shown again and never sent to the browser. You can test a key, remove it, and set the model names.

Providers: Google Gemini, Meta, Amazon Bedrock, any OpenAI-compatible service (including one you run yourself, if the server allows private addresses), and Anthropic. The **Mouser** key for parts prices and the **Parallel** key for finding where to buy tools are here too.

## Voice & camera

![Voice and camera](../assets/screens/40-settings-voice.webp)

Where speech comes from (browser, provider or automatic), the voice and speed, a test button, and whether the camera is available. See [The assistant](assistant.md).

## System

![System status](../assets/screens/40-settings-system.webp)

What this server can do right now: API and database health, whether an AI provider and the Docker toolchains are available, and what your browser supports (Web Serial for upload and the serial monitor, WebGL for 3D, camera, speech). It is the first place to look when something is unavailable.

## Keyboard shortcuts and About

The full shortcut list (also in [Keyboard shortcuts](../reference/shortcuts.md)) and version information.

## Your data

**Settings → Account → Your data**

- **Download all my data** gives one ZIP. It has `account.json` (profile, classes, plugins, publications and comments) and every project as a ZIP you can import again. Saved API keys are never included.
- **Delete account** removes your projects, uploads, builds, publications (with their comments), comments you wrote, classes you teach, plugins and saved keys. It asks for your password, a two-factor code if 2FA is on, and for you to type DELETE. Teachers keep copies of work you handed in to them. This cannot be undone.

