# Not built yet

[Back to the README](../../README.md)

**Made-up players only.** The database refuses anything else, on purpose, until
the legal questions are answered. The server also refuses to start outside
development, because there is no SMS or WhatsApp sender yet.

The app still shows the older name, CourtScout.

Players and guardians: only a reviewer can take a guardian away, with `needs-guardian`. Nobody is warned before a yes runs out.
A card that a guardian made can't become the player's own. What a former guardian blocked isn't carried over to a player of 18.
A player who turns 18 reads it only when they open the app or the site: no message goes out.

The mobile app has no iPhone version, no reviewer screens (they are on the
website) and no push notifications.

The website has the dark orange design and a light one, in Arabic and English.
Its name, شوفني باسكت (Shoofni Basket), is for now. It was tried in Chrome only, not on an iPhone or in Safari.

SMS or WhatsApp codes, push notifications, backups.
The consent texts are drafts for the lawyer to replace.

Before real families:
- The `open_account` text should also say that the guardian gets an account that stays, that the reviewer sees
  both phones and may call, that the yes lasts 365 days, and what remains after erasure.
- Withdrawing erases the proof that a yes was given. The lawyer says what to keep and how long.
- The guardian is warned before the yes runs out.
- A daily ceiling and an alarm for paid messages.
- The sign-up form doesn't show which age passes.

The privacy policy, the terms and a public page for deleting an account are on the website (`/privacy`, `/terms`,
`/delete-account`) and linked from the app. All three are drafts. Before they count:
- `web/src/operator.ts` needs who runs the site, the contact, the hosting and messaging companies, how long backups, reports
  and the history are kept, that those companies protect the data as well, and the start date. The pages mark each gap, and call themselves drafts until there is a start date.
- The policy promises to ask for consent again if a change touches what somebody agreed to. The code does this only for who sees the card
  (`consent_texts.everyone`). Any other change of a consent text needs its own rule for the old yeses.
- The terms let the site use photos, videos and card details in marketing, as Karim asked, and say that we haven't begun.
  The permission is part of the terms for everyone, without a separate tick (Karim). The server keeps both yeses and a reviewer can
  record a "no marketing" for one player. Before it starts: the website's pages for the terms, a list of what was used where, so that
  a withdrawal can be followed, and a lawyer's answer for players under 18.
- A server started with other times than the defaults above breaks what the policy says: change `operator.ts` too.
- A lawyer reviews them, and writes the limits of responsibility, and the law and court.

Before a store release: the app asks for the terms, as the server needs.
