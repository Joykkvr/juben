import { defineConfig } from 'prisma/config'

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  // 只有生成迁移文件时用得到，不会真的写这个文件。
  // 不填的话 prisma migrate diff 会失败，却仍然返回成功，输出是空的。
  datasource: { url: 'file:./unused.db' },
})
