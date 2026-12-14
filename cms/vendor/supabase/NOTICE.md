# Supabase components

Button, Badge, Input, size constants and getExplicitTabIndex are adapted from
https://github.com/supabase/supabase/tree/ff12dda7eaeeaab9cdacbeac0b0a415047f81ca9/packages/ui
under Apache-2.0 (LICENSE retained alongside this notice).

Changes: local import paths, selected size constants. The cn helper composes clsx
and tailwind-merge. The CMS uses its own semantic color tokens and application layout inspired by Supabase Studio.
It does not use Supabase's service, branding or trademark as its product identity.

Research references (29 October 2026):
- Supabase Studio and shared UI: https://github.com/supabase/supabase
- Payload CMS (MIT): https://github.com/payloadcms/payload — content/media editing reference.
- Strapi: https://github.com/strapi/strapi — administration navigation reference; no code copied.

Only the Supabase components listed above were copied. Their source is pinned for
reproducibility; dependency installs and generated Tailwind output stay in cms/.
