# Documentation

Project documentation for JnU EduPortal. For an overview, setup and tests, see the [main README](../README.md).

| Folder / file | What's in it |
|---|---|
| [production_readiness_plan.md](production_readiness_plan.md) | The 3-stage plan: what was fixed (Stage 1 security, Stage 2 data sync and free plan), how it was tested, and what remains before release (Stage 3) |
| [requirements/](requirements/README.md) | Roles and access, attendance, routine and exams, counseling, feedback, notifications, non-functional requirements, business rules |
| [features/](features/README.md) | Role matrices and the Chairman / department oversight features |
| [architecture/](architecture/README.md) | Flutter and Firebase architecture, security, App Check, Crashlytics, setup |
| [database/](database/README.md) | Firestore data model, entities, relationships, indexes and the security model |
| [api/](api/README.md) | How each feature maps to Firestore operations |
| [testing/](testing/README.md) | Security audit, offline / network, App Check and Crashlytics testing |
| [ui/](ui/README.md) | Screen catalogue |
| [CONFIGURATION_AND_SECRETS.md](CONFIGURATION_AND_SECRETS.md) | Configuration values and how secrets are kept out of the app |
| [PROJECT_PROPOSAL.md](PROJECT_PROPOSAL.md) | The original project proposal |

Some older documents describe Cloud Functions and flows from before the free-plan changes (for example, approvals and role changes now happen in the app, checked by the security rules). Where they differ, the production readiness plan and the code are the source of truth.
