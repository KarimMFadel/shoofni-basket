<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/design/logo/ar-on-dark.svg">
    <img src="docs/design/logo/ar-on-light.svg" alt="شوفني باسكت" width="300">
  </picture>
  &nbsp;&nbsp;&nbsp;&nbsp;
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/design/logo/en-on-dark.svg">
    <img src="docs/design/logo/en-on-light.svg" alt="Shoofni Basket" width="300">
  </picture>
</p>

<p align="center" dir="rtl">اللاعب يعمل كارت بفيديوهاته، والمدرب يشوفه ويعزمه على تمرين.</p>

# Shoofni Basket

Shoofni Basket ("see me, basketball") connects basketball players in Egypt with coaches and clubs.

1. A player signs up and makes a card: photo, age, height, position and short clips. Under 18, a guardian approves first.
2. A reviewer checks the card and the clips before anyone else sees them.
3. A coach looks through the players and invites one to train. Under 18, the guardian answers.

It is still in development and **holds made-up players only**. The database refuses anything else, on purpose.

## What is inside

| Folder | What it is |
|---|---|
| `backend/` | The server, in Go |
| `web/` | The website, in React with TypeScript |
| `mobile/` | The mobile app, in Flutter |
| `docs/` | Guides, decisions and research |

## Try it

With only Docker installed:

```
cd backend
docker compose --profile app up --build
```

Then open http://localhost:8080.

## Read more

- [Run and test each part](docs/guide/run.md)
- [What works, and the rules the code keeps](docs/guide/rules.md): who sees what, consent, invitations
- [Settings](docs/guide/settings.md), and going back to an older version
- [Not built yet](docs/guide/not-built-yet.md), and what is needed before real families
- [Decisions and the rest of the documents](docs/README.md), in Arabic
