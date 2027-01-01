# Attack review: player sign-up and the guardian's approval, on the website

Date: 2027-01-01 (Cairo). Reviewed commit: b253e48. Five independent reviewers, each on their own copy, running the real server with made-up people.

Verdict: the reviewed version was **NOT READY** (all five), with the four must-fix points below. A second independent look at the fixes (42543f0) found five smaller false statements or records. These are fixed and tested too, but **nobody independent has looked at that last round of fixes**.

| Reviewer | Score |
|---|---|
| Security and child safety | 11.5 / 15 (77%) |
| React engineering | 12.5 / 16 (78%) |
| Use and access | 8 / 11 (73%) |
| Testing | 6.5 / 9 (72%) |
| Children's data and store rules | 15 / 21 (71%) |

## Must fix

| Found | By | What was done |
|---|---|---|
| The guardian could stay signed in on the player's phone: the player had signed out first, the sign-out failed, or the answer to the yes was lost | all five | The server starts no session for the guardian when the approval comes from the browser or session of that player, and the page says so. Tested for the first and third case; the separate sign-out no longer exists |
| A yes could be recorded for a text that was never on the screen, if the text changed and the page loaded again | testing | The website ties the tick to the text's version. A new text needs a new yes; the name stays |
| A card could be published with "the call: recorded" though nobody called, when the guardian had once been checked as a coach | security | On the server: the call is recorded for each player by itself, and anyone who ever had a club role is held for a call |
| A player whose account is closed could not delete it | children's data | The website has the button. The server now allows it |

## Smaller points fixed on the website
- A link that ended while the page was open left the whole form there. It now says the link is over, also after the page loads again.
- "Thank you, we have your agreement" could be shown to a guardian of another player though the yes never arrived.
- A player whose request ended read "your guardian didn't agree", also when a reviewer had refused. The words now blame nobody, and also appear after a guardian withdraws.
- A birth date corrected by the guardian blocked the player's card form and then lost what was written.
- A correction of the guardian's number whose answer was lost told the player to cancel a good request.
- The waiting page offered "another message" when none had been sent, and repeated "no connection" every 20 seconds.
- Under 13: the page no longer sends the parent to something that doesn't exist. It says guardians join by invitation during the pilot.
- A girl was described as a boy to her own parent.
- A name can hold letters only, because it goes into our message.
- A coach, officer or reviewer who deletes their account is told that their players' accounts go too.
- A guardian's half-filled answer is not used after 15 minutes, and is erased at the next page opened after that, or when somebody signs in.

## Second look, only the fixes

| Found | What was done |
|---|---|
| With no connection at all, a guardian of another player could still be thanked for a yes that never arrived | The page thanks only when it knows there is one account more than before |
| "This is the player's phone, we call you first" also showed for a brother's or sister's request | The words now say a player has signed in on this phone before, and promise the call only if it is this player's phone |
| After a lost yes on the player's phone, our own button led the guardian to sign in there | On such a phone there is no button, and the page says to use their own phone |
| A yes could be recorded in a language that was not on the screen | Changing the language needs a new tick |
| A second corrected number could be called saved when the first was | The page says which number is stored |

## Left open
- Done since, and tested but not reviewed on the website: an approval from a phone where any player signed in waits for a call; the player reads, before sharing the link, that whoever opens it sees their first name and age; a warning before a card change that may need a new call; a general report form, also for a player who still waits.
- **Before real families:** who runs the site, how to reach them, and a privacy policy. The guardian is asked to agree without any of this. The words are for Karim and the lawyer.
- We don't say that a coded mark of the two phone numbers stays after erasing (7 days, or 90 after a no). For the lawyer's text.
- An approval in another browser on the same phone can't be noticed. The page after the yes now offers to sign out, and the reviewer's call is the real protection.
- A held approval now ends after 30 days (the backend thread's choice). Nobody warns the guardian before the yearly agreement ends.
- The website asks "are you sure?" before a no, because a no erases the player's details. The specification says one tap.

## Dropped by the reviewers themselves
Secret of the link leaking (it reaches no address, header or other site), HTML in the name, approving without the code, a guardian who is also a coach not finding the page, a guardian with an account already being locked out.

## Checks after the fixes
- 53 of 53 browser tests in Chrome for afd0655, phone and computer size, both looks, both languages, automatic accessibility check, against the real server with made-up people. 15 of them are new and cover what the reviewers found.
- After the later additions: 50 of 53 passed in one run, a test clash stopped it, and that test and the 28 around it passed after the fix.
- 13 of 13 unit tests. Types clean. The backend's own tests were run by its thread, not here.

Not run: Safari, Firefox, any real phone, WhatsApp's own browser, real messages.
