-- CreateTable
CREATE TABLE "providers" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "models" TEXT NOT NULL,
    "is_on" BOOLEAN NOT NULL,
    "created_at" DATETIME NOT NULL,
    "last_used_at" DATETIME,
    "fault" TEXT
);

-- CreateTable
CREATE TABLE "ai_uses" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "started_at" DATETIME NOT NULL,
    "ms" INTEGER NOT NULL,
    "user_id" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "script_id" TEXT,
    "title" TEXT NOT NULL,
    "project_id" TEXT,
    "project_name" TEXT NOT NULL,
    "provider_id" TEXT,
    "provider_name" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "cost" REAL,
    "failure" TEXT,
    CONSTRAINT "ai_uses_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "ai_uses_script_id_fkey" FOREIGN KEY ("script_id") REFERENCES "scripts" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ai_uses_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "ai_uses_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "providers" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ai_uses_started_at_idx" ON "ai_uses"("started_at");

-- CreateIndex
CREATE INDEX "ai_uses_script_id_idx" ON "ai_uses"("script_id");
