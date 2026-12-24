# Chryna Discord ticket administration

All commands below require **Manage Server** or **Manage Channels**. They are slash commands and write to the same Neon ticket tables used by the dashboard contract.

## Create a panel

Run `/ticket-setup` and choose:

- **Single Ticket** — one button and one ticket type.
- **Multiple Tickets** — one button per enabled ticket type.
- **Selective Tickets** — a dropdown for choosing a ticket type.

Choose the panel channel, optional default ticket category, optional support access role, title and description. Multiple and Selective panels start with six types: General Support, Custom Role, Host Giveaway, Giveaway Prize Claim, Content Creator and Pro Player. Single starts with General Support only.

The response includes a panel ID. Use `/ticket-panels` later to list panel IDs and sync errors.

## Add and configure ticket types

Use `/ticket-type-add` with the panel ID, label and description. Optionally set a ticket category and access role.

Permission modes:
- **Access only** — access role can view and respond.
- **Access + Mention** — an access role and a separate mention role are both required; the mention role is pinged on ticket creation.
- Mention-only is intentionally unsupported.

The command returns the generated type key. Keep it for later commands. A Discord panel supports up to 25 enabled types. Single mode supports exactly one enabled type.

Use:
- `/ticket-type-edit` — update label, description, button style, emoji or category.
- `/ticket-type-roles` — update access/mention role settings.
- `/ticket-type-requirements` — set eligibility text shown before the member continues.
- `/ticket-type-toggle` — enable or disable a type.
- `/ticket-type-order` — move an enabled type to a 1-based display position.
- `/ticket-type-delete` — permanently delete a type only if it has never been used. Types with ticket history must be disabled instead so old tickets retain their configuration context.

External requirements such as follower counts or competitive rank are reviewed by staff; the bot does not claim to independently verify external services.

## Questions

Use `/ticket-question-add` to add a question. Each question has:
- A label up to 45 characters (Discord modal limit).
- Short-answer or paragraph style.
- Required or optional response.
- Optional placeholder.
- Maximum answer length from 1 to 1,000 characters.

A ticket type supports up to 12 questions. Discord modals allow five fields per page, so questions 6–12 are collected in additional pages. Use `/ticket-question-remove` with the 1-based question position to remove a question.

## Panel management

- `/ticket-panel-edit` — change title, description, mode, colour or panel channel. When moved, the old message is marked retired and a new panel is published in the new channel.
- `/ticket-panel-toggle` — disable or re-enable the panel.
- `/ticket-panel-logs` — choose the channel for closed-ticket transcripts.

The bot synchronizes panel changes automatically. Successful sync time and errors are stored on the panel row.

## Ticket lifecycle

Members open tickets from the published panel. The ticket channel includes:
- Claim (authorised staff only).
- Close (opener or authorised staff; a reason is required).
- Reopen (opener or authorised staff).
- Delete (authorised staff, only after close).

Closing stores a transcript and event record. If a transcript log channel is configured, Chryna posts the transcript there. The database keeps the transcript for authorised staff tooling.

## Staging validation checklist

Before production deployment, test in the private Chryna support server:
1. Create one panel in each of the three modes.
2. Verify Single has one button, Multiple has separate buttons, and Selective has a dropdown.
3. Add a type with Access only and another with Access + Mention; verify visibility and ping behaviour.
4. Add six or more questions and submit all pages.
5. Verify requirements acknowledgement and staff review.
6. Disable and re-enable a type and panel; verify panel message updates.
7. Move a panel channel and verify the old message is retired.
8. Open, claim, close with a reason, inspect transcript delivery, reopen and staff-delete a test ticket.
9. Verify users without Manage Server/Manage Channels cannot run setup commands.
10. Check logs for panel sync errors and Discord permission failures.

Do not deploy this branch to a public production server until staging validation is complete.
