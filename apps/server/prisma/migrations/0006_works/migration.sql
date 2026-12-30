-- CreateTable
CREATE TABLE "works" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "script_id" TEXT,
    "title" TEXT NOT NULL,
    "place" TEXT NOT NULL,
    "posts" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "created_at" DATETIME NOT NULL,
    "updated_by_id" TEXT NOT NULL,
    "updated_at" DATETIME NOT NULL,
    "deleted_by_id" TEXT,
    "deleted_at" DATETIME,
    CONSTRAINT "works_script_id_fkey" FOREIGN KEY ("script_id") REFERENCES "scripts" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "works_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "works_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "users" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "works_deleted_by_id_fkey" FOREIGN KEY ("deleted_by_id") REFERENCES "users" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "works_script_id_idx" ON "works"("script_id");
