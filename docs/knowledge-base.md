# Knowledge base

Owners and admins write articles. Anybody can read the public ones in the help center of the [portal](portal.md), without an account.

## Who reads what

| Article                      | Owner, admin | Agent | Visitor |
| ---------------------------- | ------------ | ----- | ------- |
| Draft                        | Yes          | No    | No      |
| Published, for everybody     | Yes          | Yes   | Yes     |
| Published, only for the team | Yes          | Yes   | No      |

For everyone who may not read it, the answer is 404. So nobody can find out which drafts exist.

## Rules worth knowing

- **A new article is a draft.** Publishing is a step of its own, and it is in the audit log like unpublishing and deleting.
- **The address comes from the title** and stays the same after the first publishing, so links keep working. Titles in Hindi and other languages keep their letters.
- **The text is Markdown.** HTML in it is shown as text and never run. Pictures work only from `https` addresses. Messages use the same renderer, but there a picture is only a link.
- **Categories** are the subjects on the start page. One with articles in it cannot be deleted.
- **Search** finds whole words in the title and the text, best match first, and only in this workspace.
- **Votes:** one for each visitor, remembered with a random cookie. A second vote replaces the first. The list of articles shows "3 of 4" and the number of views. What people wrote with a "No" is below the article, for owners and admins, without a name.

## Where the code is

`server/src/modules/articles/` has `article.service.ts` for staff and `help-center.service.ts` for visitors. They are two files on purpose: the second one can only ask for articles that are published and public. The screens are in `client/src/features/articles/` and `client/src/features/portal/Help*.tsx`.

## Known limitations

- `invoice` does not find `invoices`, because the search looks for whole words.
- Renaming a category changes its address. An old link to it shows an empty list.
- Two people who edit one article at the same time do not notice each other. The last one who saves wins.
- Every visit counts as a view, also a reload. There are no versions and no translations, as planned.
