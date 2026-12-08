// Prisma's constructor needs a URL. Unit tests must never use a real database.
process.env.DATABASE_URL =
  'postgresql://workspace_unit@127.0.0.1:1/workspace_unit_test';
