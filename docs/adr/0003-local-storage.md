# Separate library records from sign-in data

Use local SQLite for profile metadata, courses, lessons, and per-lesson download progress. Chromium manages sign-in data in its own profiles. Keep cookies and session tokens out of the terminal app, its database, and the repository. This lets a user sign in again after a session expires without losing their download history.
