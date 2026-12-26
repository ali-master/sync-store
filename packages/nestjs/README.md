# @usex/nestjs

Import `sessionProvider` from `@usex/nestjs`. Use a ServerStorageClient and a trusted authentication callback. Require sign-in and authorize the selected branch before issuing a session. Never send the parent credential to the browser. Inject `SYNC_STORE_SESSION` and convert a null result into a 401 response.
