# Requirements: ClaimMate

## Introduction
ClaimMate helps a driver in Zimbabwe go from an accident to a complete insurance claim pack,
using three AI agents (Scene, Document, Claim) that share one case file.

## Requirement 1 – Start a case and stay safe
**User story:** As a driver who has just had an accident, I want calm first steps,
so that I stay safe and don't make mistakes at the scene.

Acceptance criteria:
1. WHEN the user taps "I've had an accident" THEN the system SHALL create a new case with a unique case ID.
2. WHEN the user answers the quick questions (anyone hurt? cars still where they stopped? police called? other driver present?)
   THEN the Scene Agent SHALL return a short numbered checklist of next steps.
3. IF the user says someone is hurt THEN the system SHALL show emergency numbers first
   and tell the user to get help before using the app.
4. The Scene Agent SHALL remind the user not to admit fault or pay an admission of guilt fine
   before talking to their insurer, and to report to the police within 24 hours.
5. The Scene Agent SHALL list the photos to take (each car's damage, both number plates,
   the scene, the other driver's licence).

## Requirement 2 – Read photos and documents
**User story:** As a driver, I want to photograph documents instead of typing,
so that I don't make spelling mistakes while shaken.

Acceptance criteria:
1. WHEN the user uploads a photo and labels it (my licence, other driver's licence, number plate,
   police report, damage, scene, quotation) THEN the Document Agent SHALL extract the matching fields.
2. Licence → full name, licence number, expiry date. Number plate → plate number.
   Police report → RRB/TAB number, station, date, time, place, who was charged.
   Damage → which parts are damaged and how badly (short description).
   Quotation → panel beater name and total amount.
3. IF a photo is blurry or unreadable THEN the Document Agent SHALL say which field it could
   not read and ask for a retake.
4. The user SHALL be able to check and correct every extracted field before it is saved.

## Requirement 3 – Fill the gaps
**User story:** As a driver, I want the app to tell me what is still missing,
so that my claim is not delayed.

Acceptance criteria:
1. The Claim Agent SHALL compare the case file with the required list: claim form details,
   police report number, copy of own licence, other driver's details and insurer,
   damage photos, and three quotations (or a note that the insurer will assess the car itself).
2. WHEN items are missing THEN the system SHALL show a checklist with ✅ done and ⬜ missing.
3. The system SHALL NOT mark the claim pack "ready" while a required item is missing.

## Requirement 4 – Build the claim pack
**User story:** As a driver, I want one finished claim pack, so that I can send it to my insurer
(or the other driver's insurer) in one go.

Acceptance criteria:
1. The user SHALL choose the claim type: claim on my own insurance, or claim against the
   other driver's insurer.
2. The Claim Agent SHALL write a clear, factual accident description from the user's answers
   and the extracted details (no guessing; unknown facts are marked "not provided").
3. The claim pack SHALL show: case ID, both drivers, both vehicles, insurers, accident date/time/place,
   police report number, damage summary, quotations, photo list and the description.
4. The user SHALL be able to save the claim pack as a PDF (browser print).
5. WHEN the user taps "Send to insurer" THEN the system SHALL show a simulated confirmation
   and a ready-to-send email message (demo only).

## Requirement 5 – Privacy and trust
1. The API key SHALL stay on the server.
2. The app SHALL show a note that it gives general guidance, not legal advice.
3. The demo SHALL use only fake documents and fake people.
