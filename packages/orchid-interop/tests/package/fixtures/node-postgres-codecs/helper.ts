import { nodePostgresCodecs } from "@kern-orm/orchid-interop/codecs/node-postgres"

export const codecs = nodePostgresCodecs()

export const createCodecs = (options: Parameters<typeof nodePostgresCodecs>[0]) =>
  nodePostgresCodecs(options)
