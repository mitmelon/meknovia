# The assistant, voice and camera

The assistant is in the panel on the right (`Ctrl/⌘ I` shows or hides it). It's a copilot that knows your project, not a separate chat.

## What it needs

An **AI provider**, either set up on the server or your own key in **Settings → AI providers & keys**. Without one the panel says *Assistant unavailable* and the rest of the workspace keeps working.

## What it can see

It does **not** get your whole project history on every message. It gets what is relevant:

- your project's brief and settings,
- the files and records related to your question,
- a short summary of build progress (where you are, the current step, your note),
- the devices you've connected,
- if you choose, **recent serial output** (the serial button next to the message box),
- any **photos, PDFs or videos** you attach (the picture button),
- a **camera frame or clip** (below).

## Modes

Next to the send button choose **Reason** (careful, step-by-step), **Code** (writing and fixing code) or **Fast** (quick answers). Which model answers depends on the providers you've configured.

## It proposes; you decide

When the assistant suggests a file, it appears in a **Save proposed file** box: you read it and choose to save it, or don't. Nothing the model writes changes your project without you confirming. You can clear the conversation at any time.

It is told never to confirm that a circuit is electrically correct from a photo alone, and its replies carry a note that this is AI guidance, not certified engineering advice. Treat it that way.

## Camera

Turn the camera on to point it at your build. You can **attach a frame**, or **record a clip of up to 30 seconds**, and ask about what it shows. Cameras need your permission in the browser and are only used when you turn them on.

## Voice

You can talk to the assistant and have replies read out.

- By default the browser's built-in speech is used where it exists.
- If the browser has no speech support, or you choose **AI provider** in the voice menu, MEKNOVIA uses your provider's speech-to-text and text-to-speech instead. The audio goes to that provider.
- Set the voice, speed and language in **Settings → Voice & camera**, and test it there.

Microphone and speech need your permission and, for most browsers, a secure page (`localhost` or HTTPS).

## Privacy

Provider keys stay on the server and are never sent to the browser. What you send in a message (including attached photos and serial output) goes to the AI provider you've configured. Don't attach anything you wouldn't send to that provider.
