<p align="center"><img src="./docs/icon.svg" width="104" height="104" alt="ChatNotify"></p>

<h1 align="center">ChatNotify</h1>

<p align="center">Get a Telegram alert when a ChatGPT response or a Codex web task finishes.</p>

<p align="center"><strong>✓ English</strong> &nbsp; <a href="./README.es.md"><img src="./docs/es.svg" alt="Leer en español" align="middle"></a></p>

<p align="center">
  <a href="https://github.com/stranno/ChatNotify/releases/latest"><strong>↓ Download extension</strong></a>
  &nbsp; · &nbsp; <a href="#installation">Installation</a>
  &nbsp; · &nbsp; <a href="#troubleshooting">Troubleshooting</a>
</p>

Leave the conversation open in Chrome or Edge and switch to another tab. ChatNotify can send the title, elapsed time and a button that takes you back to the conversation. **Codex web support is experimental** and covers conversations at `chatgpt.com/local/…` and tasks at `chatgpt.com/codex/tasks/…`.

🟢 **ChatGPT** uses a green button. 🔵 **Codex** uses a blue one. The chat title appears on its own line above the duration. Button colors depend on your Telegram client. For separate GitHub Actions alerts, see the [optional workflow example](./examples/telegram-actions.yml).

## Installation

1. Download [ChatNotify-v0.2.3.zip](https://github.com/stranno/ChatNotify/releases/download/v0.2.3/ChatNotify-v0.2.3.zip) and extract it to a permanent folder.
2. Open `chrome://extensions` or `edge://extensions` and enable **Developer mode**.
3. Choose **Load unpacked** and select the folder containing `manifest.json`.
4. Click ChatNotify in the extensions menu and set up Telegram.

**Updating from an earlier version?** Extract the new files into the same folder and click **Reload** on the extension card. Keeping the same folder helps preserve your settings.

Requires Chromium 102 or later with Manifest V3 support. The extension interface is in English. No server, OpenAI API key or build step is required.

On installation or update, ChatNotify uses the `scripting` permission and access to `https://chatgpt.com/*` to reconnect open tabs without reloading the page. If the browser requests access to that site, allow it for detection to work. For a response already in progress, timing restarts at reconnection.

## Connect Telegram

1. Create a bot with [@BotFather](https://t.me/BotFather). For a private chat, open the bot and send `/start`. For a group, add the bot. For a channel, grant it permission to post as an administrator.
2. Enter the **Bot token** and **Chat ID** in ChatNotify. Use the exact Bot API ID, including its sign.
3. Click **Save & send test**. This checks Telegram delivery even when automatic alerts are disabled.

| Destination | Example |
| --- | --- |
| Private chat | `123456789` |
| Basic group | `-123456789` |
| Channel or supergroup | `-1001234567890` |
| Public channel | `@my_channel` |

For a private channel link like `https://t.me/c/1234567890/42`, the middle number is the channel ID. The [Bot API conversion](https://core.telegram.org/api/bots/ids) is `-(1000000000000 + channel_id)`, giving `-1001234567890`. Apply it only to the raw channel ID.

## Check automatic alerts

Notifications are enabled by default for runs lasting **30 seconds or longer**, even in the foreground. Title and link are included by default. Turn on **Notify only when ChatGPT is not focused** to silence alerts while you are viewing the tab.

For a quick check, set **Minimum response time** to `0`, leave the focus filter off and save. Start a short response or open a running Codex task. Keep that tab open. ChatNotify waits five seconds after the last visible stop control or streaming marker disappears. This wait is excluded from the duration, which starts when ChatNotify first detects activity.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Telegram says `chat not found` | Check the ID, bot membership, posting permissions and whether you sent `/start` to the correct bot. |
| The test works but automatic alerts do not | If reconnection fails, refresh the affected tab. Check the duration and focus filters. Reopen settings to see **Last Telegram request**. |
| The alert is early or late | Tool pauses can hide activity markers. Background tabs can also be throttled. Keep one tab per task to avoid duplicates when there is no new message ID. |
| Delivery is unknown | Check Telegram before sending a test. ChatNotify avoids automatic retries because Telegram may have accepted the message. |

Clicking a recognized stop control cancels the alert. Closing, reloading or leaving the conversation can interrupt detection. An alert means activity ended, even if the task failed. Website changes can affect detection. Desktop apps and the CLI are outside the extension’s scope.

## Privacy and development

ChatNotify watches interface changes on `https://chatgpt.com/*` without polling. Each eligible alert makes one request to `https://api.telegram.org/*`. Prompts and response bodies are excluded. Titles and links can reveal sensitive details to everyone in the destination chat. Disable either field in settings.

The `storage` permission keeps the token, chat ID, preferences, recent notification IDs and delivery status locally. Access is restricted to privileged extension contexts. Credentials are neither synced nor encrypted at rest. Never share your token.

Run `node --test` from the repository root with Node.js 22 or later. No dependencies are required.

ChatNotify is independent of OpenAI and Telegram.
