# ChatNotify

A lightweight Chrome and Edge extension that sends a Telegram notification when a ChatGPT response finishes. This branch also includes experimental support for Codex tasks on chatgpt.com.

Useful for long-running conversations, research and coding tasks: leave ChatGPT open, switch to something else, and get notified when the answer is ready.

No server, OpenAI API key, build step or external dependencies are required.

## Features

- Telegram notifications with the conversation title, generation duration and a direct link.
- Configurable minimum response time (30 seconds by default).
- Optional notifications only when the ChatGPT tab is not focused.
- Duplicate notification protection and explicit cancellation detection.
- Local bot configuration, test notifications and last-delivery status.
- Lightweight Manifest V3 extension using a DOM observer instead of continuous polling.

## Installation

1. Clone this branch or download and extract its source ZIP for Codex support. The [v0.1.0 release](https://github.com/stranno/ChatNotify/releases/tag/v0.1.0) predates these changes.
2. Open `chrome://extensions` in Google Chrome or `edge://extensions` in Microsoft Edge.
3. Enable **Developer mode** and select **Load unpacked**.
4. Choose the extracted folder containing `manifest.json`.
5. Open ChatNotify from the extensions menu and configure your Telegram bot.
6. Reload any ChatGPT tabs that were already open.

There is nothing to compile. The extension requires a Manifest V3-compatible browser (Chromium 102 or newer).

## Telegram setup

1. Create a bot with [@BotFather](https://t.me/BotFather), or reuse an existing bot.
2. For private messages, open a conversation with the bot and send `/start`. For a channel, add the bot as an administrator with permission to post messages.
3. Enter the bot token and the destination's exact Bot API chat ID in ChatNotify.
4. Select **Save & send test**. A confirmation message should appear in Telegram.

### Chat IDs

| Destination | Example |
| --- | --- |
| Private conversation | `123456789` |
| Basic group | `-123456789` |
| Channel or supergroup | `-1001234567890` |
| Public channel | `@my_channel` |

For numeric IDs, use the exact Bot API ID, including its sign. Do not add a prefix to an ID that is already in Bot API format.

For a private channel, copy a message link such as `https://t.me/c/1234567890/42`. The middle number is the channel's MTProto ID. Convert it to a Bot API ID with `-(1000000000000 + channel_id)`, as described in the [official Telegram documentation](https://core.telegram.org/api/bots/ids).

If Telegram returns `400: Bad Request: chat not found`, check the destination ID, bot membership and that the token belongs to the intended bot.

## Settings

| Setting | Default |
| --- | --- |
| Enable notifications | On |
| Minimum response time | 30 seconds |
| Notify only when ChatGPT is not focused | Off |
| Include conversation title | On |
| Include direct conversation link | On |

For occasional long-running responses, enable the focus filter and keep the minimum time at 30 seconds or higher. Set it to zero temporarily to test with a short conversation.

## Codex on the web

Keep the individual conversation or `/codex/tasks/<id>` tab open. ChatNotify watches visible stop controls and assistant streaming markers. Both must disappear for five seconds before delivery. This delay is excluded from the reported duration. An explicit click on a recognized stop control cancels the alert.

To check detection, set the threshold to zero, disable the focus filter and run a short task. Reopen settings to check the last Telegram request. The test button checks delivery only.

Detection depends on the current web interface. A pause without either signal can look like completion, and a finished task may have failed. When no fresh message ID is available, duplicate protection applies within one tab. Keep one tab per task. The extension cannot observe desktop apps, the CLI or closed tabs.

## Privacy and permissions

The extension uses local browser storage for its bot token, chat ID and preferences. Storage access is restricted to privileged extension contexts; credentials are not synchronized or transmitted to ChatGPT. They are not encrypted at rest.

When an alert is sent, the extension contacts only the Telegram Bot API. A notification includes its duration and, if enabled, the conversation title and link. The actual prompts and response text are not included. Anyone with access to the destination chat can see the fields sent there.

- `storage`: save the configuration, recent notification identifiers and delivery status.
- `https://chatgpt.com/*`: observe response generation in the ChatGPT web interface.
- `https://api.telegram.org/*`: deliver messages directly to Telegram.

Never share or commit your bot token.

## Limitations

ChatNotify detects changes in the ChatGPT web interface rather than using an official response-completion API. Changes to the site may require updates.

The browser and conversation tab must remain open and active enough for the extension to run. Closing, reloading or navigating away from a generating conversation can prevent its final notification. Browser background throttling may delay alerts.

Telegram delivery errors are shown in the settings page. Failed or ambiguous requests are not retried automatically to avoid duplicate messages.

ChatNotify is an independent project and is not affiliated with OpenAI or Telegram.

## Development

All source files are plain JavaScript, HTML and CSS. No package installation is necessary.

To run the automated tests with Node.js:

```sh
node --test
```
