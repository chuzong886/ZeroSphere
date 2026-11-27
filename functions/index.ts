import { createDatabaseClient, createSiteContext, requireUser } from './_qoder/backend.mjs'
import { application, errorResponse } from './routes.mjs'

const handle = application({ db: createDatabaseClient(), requireUser })

Deno.serve(async request => {
  let context
  try {
    context = createSiteContext(request)
    return await handle(context)
  } catch (error) {
    return errorResponse(error, context?.requestId ?? crypto.randomUUID())
  }
})