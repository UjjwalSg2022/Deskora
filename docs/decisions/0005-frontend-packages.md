# 5. Packages for the frontend

**Decision:** the client adds `radix-ui` (dialogs and menus) and `motion` (short transitions). End-to-end tests are a workspace of their own, `e2e/`, with Playwright and axe. React Hook Form was already planned.

**Why:** a dialog must hold the keyboard focus, close on Escape and give the focus back. That is easy to get wrong, and Radix has solved it. It has no styling, so the design stays ours. Everything else, such as buttons and fields, is plain HTML with Tailwind.

`motion` is loaded after the first page is visible, and it follows the reduced-motion setting of the device.

**Cost:** two more dependencies to update, and the browser tests need a download of about 500 MB once.

**Review:** if Radix stops being maintained, only `components/ui/Dialog.tsx` and `Menu.tsx` have to change.
