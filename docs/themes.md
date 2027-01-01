# Themes and appearance

Settings → Appearance. Every choice is visible in the whole app at once. It is kept in the browser of this device, not on the server, and "Reset the appearance" brings back what the organisation has set.

![The themes in the settings, each with a small picture of the app](images/themes.png)

## Themes

| Name | Value | |
| --- | --- | --- |
| System Adaptive | `system` | Arctic Light or Nemux Midnight, like the system |
| Nextcloud Adaptive | `nextcloud` | neutral greys with the main colour of this Nextcloud, like the system |
| Nemux Midnight | `dark` | deep blue |
| Graphite | `graphite` | neutral dark, orange |
| Nord | `nord` | the cold colours of the [Nord palette](https://www.nordtheme.com/) |
| OLED Black | `amoled` | real black, saves power on OLED screens |
| Forest | `forest` | dark green |
| Lavender | `lavender` | light violet |
| Arctic Light | `light` | light blue |
| Enterprise | `enterprise` | light and calm, with a dark navigation |

`system`, `light`, `dark` and `amoled` have the values of alpha 2, so a choice from there stays.

## Accent colour

The colour of the theme, the ones of the organisation, eleven that are ready to use, or any colour: by area and slider, as HEX or RGB. Below the picker stands how well text can be read on it.

Every accent colour works with every theme, because the app works out the rest: text on the accent is black or white, and links, own messages and the selected conversation get lighter or darker until text on them has a contrast of at least 4.5:1 (WCAG AA). [Unit tests](../tests/unit/theme.test.ts) check all themes with all suggested colours and some extreme ones, and a browser test measures the text on the real pages.

## Other settings

Density, size of text and pictures, roundness of messages, grouping of messages, pattern behind the conversation, and less motion. Without a choice, motion follows the system.

## Who decides

1. The theme of the organisation, when people may not choose their own
2. The choice of the person on this device
3. The default of the organisation
4. The default of Nemux Talk

Text size, density and motion are always up to the person, because they are needed to read. [For administrators](admin/branding.md).

The colours are there before the app is loaded: a small script in the head of the page sets them, without a request.

## For developers

All palettes are in one file, [`themes.json`](../apps/nextcloud-app/themes.json). The app, the page, the server and the administration read the same file. [`theme.ts`](../apps/web/src/lib/theme.ts) turns a palette and an accent into CSS variables such as `--surface`, `--muted` or `--own`. Components use these variables and no colours of their own.

A new theme needs an entry in `palettes`, its name in `presets`, a name in the translations, and green tests.
