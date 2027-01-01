# Export and import of the branding

For moving the branding from a test server to the real one. The file is JSON:

```json
{
  "format": "nemux-talk-branding",
  "version": 1,
  "values": { "name": "Example Chat", "primaryColor": "#aa3300" },
  "images": { "icon": "iVBORw0…", "logo": "iVBORw0…" }
}
```

- `values` holds the fields of the [branding](../admin/branding.md). What is missing gets its default.
- `images` holds PNG files in base64. Both are optional.
- The file has no secrets, no addresses of the server and no data of people. Feature switches and push settings are not part of it.

An import **replaces** the whole branding. Everything is checked first, with the same rules as in the form. A file with an unknown key, another version, or one invalid value is refused, and nothing changes. The limit is 6 MB.

Export before you import, and you have a way back.
