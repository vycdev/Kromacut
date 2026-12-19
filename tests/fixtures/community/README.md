# Community validator fixture

A **test fixture**, not a real profile. `tests/communityCatalog.test.ts` validates this folder the
same way it validates `community/`, and builds its bad-submission cases from it. It lives outside
`community/`, so the app never lists or downloads it.
