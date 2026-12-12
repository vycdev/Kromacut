# Schedule an in-app announcement

[Edit notifications.json on the notifications branch](https://github.com/vycdev/Kromacut/edit/notifications/notifications.json). Commits there change the public feed independently of app releases. Only put public information in the file, including for future announcements.

1. Generate a fresh UUID for each new announcement, for example with `node -p "require('node:crypto').randomUUID()"`.
2. Add an object to the `notifications` array. Use the example below with your own UUID, dates and copy. Keep other scheduled entries.
3. Commit to `notifications` and [check the raw feed](https://raw.githubusercontent.com/vycdev/Kromacut/refs/heads/notifications/notifications.json). Allow at least 15 minutes plus GitHub cache time before the start.
4. To correct a typo, keep the same UUID. To withdraw a notice, remove it. Open editors pick up the change at the next successful check. Remove expired entries when convenient. An empty feed is `{"notifications":[]}`.

## Example

The dates in this example are in the past.

```json
{
    "notifications": [
        {
            "id": "60fc2795-a156-45bb-aec3-7ae4ee40982b",
            "startsAt": "2025-12-10T09:00:00Z",
            "endsAt": "2025-12-17T18:00:00+02:00",
            "title": "Project files",
            "message": "Use Save project to keep your image and settings together in a .kproj file.",
            "translations": {
                "ro": {
                    "title": "Fișiere de proiect",
                    "message": "Folosește Salvare proiect pentru a păstra imaginea și setările într-un fișier .kproj."
                }
            }
        }
    ]
}
```

- Both timestamps must include a time zone. `Z` means UTC. The start is inclusive and the end is exclusive. The editor uses the device clock.
- Supply a plain English title (up to 100 characters) and message (up to 500). HTML and Markdown display as text. Optional translations need both fields and follow the same limits. Supported keys are `en`, `fr`, `de`, `it`, `ro`, `es`, `ja`, `zh-CN`, `hi`, `pt-PT`, `uk` and `bn`. Missing or invalid translations fall back to the main text.
- The editor skips malformed entries and keeps the first valid occurrence of a UUID, ignoring case. One card appears at a time, starting with the most recently started eligible announcement. File order breaks ties. Dismissing a card or reaching its end time makes room for the next eligible one.

## Delivery

The web and desktop editors read the feed on opening and every 15 minutes while visible. On returning to the editor they check if a poll is due. A downloaded schedule starts and expires locally even if the network drops. A closed app receives no system notification. An announcement that expires between visits is skipped.

A UUID is recorded on display, before dismissal. Tabs in the same browser profile share the record. Each desktop installation and browser profile keeps its own history. Clearing local app data clears that history. If the editor cannot store the record, it skips the notice to avoid repeating it. Users can turn off **In-app announcements** in Settings independently of desktop updates.
