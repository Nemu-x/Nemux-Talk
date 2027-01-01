# Branding

Administration settings → Nemux Talk → Branding. All of it is free, and nothing of it changes Nextcloud itself: the login page, the theme and Talk look as before.

| Field | Where it appears | Rules |
| --- | --- | --- |
| Name | Title, home screen, notifications without text | 64 characters |
| Short name | Below the icon on home screens | 12 characters, otherwise the name |
| Organisation | About | 64 characters |
| Accent colour | Buttons, links, own messages, browser bar | `#rrggbb` |
| Suggested accent colours | Offered first in Settings → Appearance | up to 8, `#rrggbb` |
| Background while the app starts | Start screen of the installed app | `#rrggbb` |
| Default theme | Until somebody chooses another one | one of the ten [themes](../themes.md) |
| Welcome heading and text | Start page on large screens | 64 and 500 characters, text only |
| Line at the end of the settings | Settings → About | 200 characters |
| Support, privacy, legal notice | Settings → About | `https` addresses |
| App icon | Home screen, tab, notifications | PNG, 64 to 4096 pixels, at most 2 MB |
| Logo | Inside of the app. Without one, the app icon is used | the same |

The previews of a desktop and a phone, in light and dark where the theme has both, change while you type. "Default" next to a field restores that field, "Reset the branding" everything.

## Who decides about the appearance

1. With the switch "People may choose their own theme and accent colour" turned off: the theme and the colour of the organisation, for everybody
2. Otherwise the choice of the person, on that device
3. Without a choice, the default of the organisation
4. Without that, the default of Nemux Talk

A new default never overwrites what somebody has chosen. Choices that exist when the switch is turned off are kept, and count again when it is turned on. Font size, density, language and reduced motion stay in the hands of each person, since they are needed to read.

The setting is part of the page that the app loads anyway. Nothing is asked periodically, and nothing is written for each person.

## Readable colours

Text on the accent colour is white or black, and the surface gets a little darker where that is needed for 4.5:1. Links, own messages and the selected conversation use a shade of the accent colour that reaches 4.5:1 as well. So every colour can be chosen.

## Installed apps

The identity of the app (`id`, `scope` and `start_url` of the manifest) never changes, so installed apps and push subscriptions stay as they are. The system decides when it takes over a new name or icon:

- Chrome and Edge check the manifest now and then, and may ask the person.
- Firefox on Android and iPhone keep the old icon until the app is installed again.

The name of the app in the list of apps of Nextcloud and its id `nemux_talk` do not change either.

## Security

- Only administrators, with a CSRF token.
- Text stays text. There is no field for HTML, CSS or scripts, and no address of an external picture or font.
- Pictures are decoded and drawn again in every size. Additional data, comments and metadata do not survive that. The size is checked before decoding, so that a small file cannot fill the memory. SVG is refused.
- Files are in the app data of Nextcloud, not in the folder of the signed app.

The licence notices and the link to the source stay in the settings, as the [AGPL](../../LICENSE) asks for it.

## Not there yet

Own ringtones, several profiles, own pictures behind conversations and own fonts. They are on the [roadmap](../../ROADMAP.md).

[Export and import](../branding/import-export.md)
