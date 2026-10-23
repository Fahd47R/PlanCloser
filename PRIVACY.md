# PlanCloser privacy boundary

## Guests

Guests see the activity, options, deadline, their own response form, and the final aggregate decision. They do not see other guests’ budgets.

## Organizers

Organizers see respondent names, option availability, response counts, and aggregate budget compatibility such as “6 of 8 fit.” They never receive an individual maximum budget, budget tier, or budget-to-person mapping.

## Decision engine

The server-side SQL finalizer reads raw private budgets only as decision inputs. It stores aggregate per-option counts and the selected option in `finalization_runs`. Public confirmation data contains the aggregate snapshot only.

## Storage and access

Budgets, edit-token hashes, and submission-key hashes are stored in Supabase Postgres. RLS and revoked direct table access force guests and hosts through narrow RPC DTOs. The browser publishable key is not a database-admin credential.
