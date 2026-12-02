import { Prisma, PrismaClient, UserRole, AccountType, TransactionType, TransactionStatus } from "@prisma/client";
import { hashPassword } from "../src/services/password.js";

const prisma = new PrismaClient();

const CHART = [
  { code: "1000", name: "Checking", type: "ASSET" as const },
  { code: "1200", name: "Accounts Receivable", type: "ASSET" as const },
  { code: "2000", name: "Accounts Payable", type: "LIABILITY" as const },
  { code: "3000", name: "Owner's Equity", type: "EQUITY" as const },
  { code: "4000", name: "Service Revenue", type: "INCOME" as const },
  { code: "6100", name: "Operating Expenses", type: "EXPENSE" as const }
];

async function main() {
  const production = process.env.NODE_ENV === "production";
  const adminEmail = (process.env.SEED_ADMIN_EMAIL ?? "admin@example.com").toLowerCase();
  const adminPassword = process.env.SEED_ADMIN_PASSWORD ?? (production ? "" : "admin123");
  const userEmail = (process.env.SEED_TEST_EMAIL ?? "user@example.com").toLowerCase();
  const userPassword = process.env.SEED_TEST_PASSWORD ?? (production ? "" : "user123");
  if (production && (adminPassword.length < 12 || userPassword.length < 12)) {
    throw new Error("Set SEED_ADMIN_PASSWORD and SEED_TEST_PASSWORD to at least 12 characters before seeding production");
  }

  await prisma.tenant.upsert({
    where: { slug: "sandbox" },
    update: {},
    create: {
      slug: "sandbox",
      name: "GD Fintech Sandbox",
      region: "US",
      dataResidency: "US",
      complianceProfile: "US"
    }
  });

  const admin = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      email: adminEmail,
      passwordHash: await hashPassword(adminPassword),
      role: UserRole.ADMIN
    }
  });

  const user = await prisma.user.upsert({
    where: { email: userEmail },
    update: {},
    create: {
      email: userEmail,
      passwordHash: await hashPassword(userPassword),
      role: UserRole.USER
    }
  });

  await prisma.account.upsert({
    where: { id: `${admin.id}-checking` },
    update: {},
    create: {
      id: `${admin.id}-checking`,
      userId: admin.id,
      type: AccountType.CHECKING,
      currency: "USD",
      balance: new Prisma.Decimal("10000.0000")
    }
  });

  await prisma.account.upsert({
    where: { id: `${user.id}-checking` },
    update: {},
    create: {
      id: `${user.id}-checking`,
      userId: user.id,
      type: AccountType.CHECKING,
      currency: "USD",
      balance: new Prisma.Decimal("250.0000")
    }
  });

  await prisma.transaction.createMany({
    data: [
      {
        id: "seed-admin-opening",
        userId: admin.id,
        accountId: `${admin.id}-checking`,
        amount: new Prisma.Decimal("10000.0000"),
        currency: "USD",
        description: "Initial admin funding",
        type: TransactionType.CREDIT,
        status: TransactionStatus.POSTED
      },
      {
        id: "seed-user-opening",
        userId: user.id,
        accountId: `${user.id}-checking`,
        amount: new Prisma.Decimal("250.0000"),
        currency: "USD",
        description: "Initial user funding",
        type: TransactionType.CREDIT,
        status: TransactionStatus.POSTED
      }
    ],
    skipDuplicates: true
  });

  const accounts = new Map<string, string>();
  for (const account of CHART) {
    const row = await prisma.ledgerAccount.upsert({
      where: { code: account.code },
      update: { name: account.name, type: account.type },
      create: account
    });
    accounts.set(account.code, row.id);
  }

  await prisma.category.upsert({
    where: { name: "Client services" },
    update: {},
    create: { name: "Client services", type: "INCOME" }
  });
  await prisma.category.upsert({
    where: { name: "Operating costs" },
    update: {},
    create: { name: "Operating costs", type: "EXPENSE" }
  });

  if (process.env.SEED_DEMO_BOOKS === "false") return;

  const existing = await prisma.journalEntry.findUnique({ where: { id: "seed-opening-journal" } });
  if (!existing) {
    await prisma.journalEntry.create({
      data: {
        id: "seed-opening-journal",
        memo: "Demo opening balance. Set SEED_DEMO_BOOKS=false before seeding a real company.",
        reference: "SEED-OPEN",
        lines: {
          create: [
            { accountId: accounts.get("1000")!, debitMinor: 1_000_000n, creditMinor: 0n },
            { accountId: accounts.get("3000")!, debitMinor: 0n, creditMinor: 1_000_000n }
          ]
        }
      }
    });
  }
}

main()
  .then(async () => {
    await prisma.$disconnect();
  })
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
