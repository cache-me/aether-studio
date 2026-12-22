import bcrypt from "bcryptjs";
import { migrate, one, pool, q } from "./db.js";
import { createProject } from "./routes/projects.js";
import { pmFromParagraphs } from "./content.js";
import { loadTypes, onSchemaChanged } from "./services/codegen.js";

const DEMO_PASSWORD = "demo1234";
const USERS = [
  { email: "rakesh@aether.studio", name: "Rakesh Swain", color: "#2D6DC4" },
  { email: "maya@aether.studio", name: "Maya Chen", color: "#E0582B" },
  { email: "leo@aether.studio", name: "Leo Fernandes", color: "#1F9D6B" },
  { email: "priya@aether.studio", name: "Priya Nair", color: "#9B51E0" },
];

const daysAgo = (d: number, h = 0) =>
  new Date(Date.now() - d * 86400_000 - h * 3600_000).toISOString();

async function main() {
  await migrate();
  console.log("Resetting database…");
  await q(`TRUNCATE users, projects, inbox_requests RESTART IDENTITY CASCADE`);

  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const users: Record<string, string> = {};
  for (const u of USERS) {
    const row = await one(
      "INSERT INTO users (email, name, password_hash, color) VALUES ($1,$2,$3,$4) RETURNING id",
      [u.email, u.name, hash, u.color],
    );
    users[u.email.split("@")[0]] = row.id;
  }

  // ── Project 1: editorial blog ────────────────────────────────────────────
  const blog = await createProject(users.rakesh, {
    name: "Aether Journal",
    description: "The Aether Labs engineering & product blog.",
    template: "blog",
  });
  for (const [k, role] of [
    ["maya", "editor"],
    ["leo", "admin"],
    ["priya", "viewer"],
  ] as const)
    await q(
      "INSERT INTO project_members (project_id, user_id, role) VALUES ($1,$2,$3)",
      [blog.id, users[k], role],
    );

  // Evolve the schema so the SDK history shows a minor (additive) and a major (breaking) release.
  const post0 = (await loadTypes(blog.id)).find((t) => t.api_id === "post")!;
  await q("UPDATE content_types SET fields = $2 WHERE id = $1", [
    post0.id,
    JSON.stringify([
      ...post0.fields,
      {
        id: "seo1",
        name: "SEO description",
        apiId: "seoDescription",
        type: "longtext",
        required: false,
        helpText: "Meta description for search engines",
      },
    ]),
  ]);
  await onSchemaChanged(blog.id, users.leo);
  const post1 = (await loadTypes(blog.id)).find((t) => t.api_id === "post")!;
  await q("UPDATE content_types SET fields = $2 WHERE id = $1", [
    post1.id,
    JSON.stringify(
      post1.fields.map((f) =>
        f.apiId === "excerpt" ? { ...f, required: true } : f,
      ),
    ),
  ]);
  await onSchemaChanged(blog.id, users.rakesh);
  const sdkRows = await q<{ id: string }>(
    "SELECT id FROM sdk_versions WHERE project_id = $1 ORDER BY created_at",
    [blog.id],
  );
  for (const [i, row] of sdkRows.entries())
    await q("UPDATE sdk_versions SET created_at = $2 WHERE id = $1", [
      row.id,
      daysAgo(21 - i * 8),
    ]);

  const types = await loadTypes(blog.id);
  const T = Object.fromEntries(types.map((t) => [t.api_id, t]));

  async function entry(
    type: string,
    data: Record<string, unknown>,
    opts: {
      published?: boolean;
      changed?: boolean;
      by?: string;
      age?: number;
    } = {},
  ) {
    const by = users[opts.by ?? "rakesh"];
    const age = opts.age ?? 1;
    const row = await one(
      `INSERT INTO entries (project_id, type_id, data, published_data, status, published_at, created_by, updated_by, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9) RETURNING id`,
      [
        blog.id,
        T[type].id,
        data,
        opts.published ? data : null,
        opts.published ? (opts.changed ? "changed" : "published") : "draft",
        opts.published ? daysAgo(age - 0.5) : null,
        by,
        daysAgo(age + 2),
        daysAgo(age),
      ],
    );
    if (opts.published) {
      await q(
        `INSERT INTO versions (entry_id, data, kind, label, created_by, created_at) VALUES ($1,$2,'publish','Published',$3,$4)`,
        [row.id, data, by, daysAgo(age - 0.5)],
      );
    }
    return row.id as string;
  }

  const rakeshA = await entry(
    "author",
    {
      name: "Rakesh Swain",
      role: "Full-Stack Engineer",
      bio: "Builds realtime systems and developer tooling.",
      avatar: null,
    },
    { published: true, age: 20 },
  );
  const mayaA = await entry(
    "author",
    {
      name: "Maya Chen",
      role: "Head of Content",
      bio: "Edits everything twice.",
      avatar: null,
    },
    { published: true, age: 20, by: "maya" },
  );
  const leoA = await entry(
    "author",
    {
      name: "Leo Fernandes",
      role: "Staff Engineer",
      bio: "Distributed systems, databases and coffee.",
      avatar: null,
    },
    { published: true, age: 19, by: "leo" },
  );

  const eng = await entry(
    "category",
    { title: "Engineering", slug: "engineering" },
    { published: true, age: 18 },
  );
  const product = await entry(
    "category",
    { title: "Product", slug: "product" },
    { published: true, age: 18 },
  );
  const culture = await entry(
    "category",
    { title: "Culture", slug: "culture" },
    { published: true, age: 18 },
  );

  const posts = [
    {
      title: "Why we chose CRDTs over operational transforms",
      slug: "crdts-over-ot",
      excerpt:
        "OT servers were hard to scale horizontally. Yjs documents synced over WebSockets changed that.",
      author: rakeshA,
      categories: [eng],
      readingTime: 8,
      featured: true,
      body: pmFromParagraphs([
        "When we started building live collaboration into Aether Studio, the obvious choice was operational transforms — the approach behind most collaborative editors of the last decade.",
        { h: 2, text: "The problem with a central transform server" },
        "OT needs a single authority to order operations. That works until you need more than one server, at which point every document must be pinned to a node and failover becomes painful.",
        { h: 2, text: "What CRDTs gave us" },
        {
          ul: [
            "Any server can relay any update — no document pinning",
            "Offline edits merge cleanly when a client reconnects",
            "Snapshots are just bytes we can store in Postgres",
          ],
        },
        { quote: "Collaboration features are 20% sync engine and 80% trust." },
        "Today, collaboration sync latency sits around 35ms and we scale the relay tier like any stateless service.",
      ]),
      published: true,
      age: 9,
    },
    {
      title: "Schema-first: generating TypeScript SDKs on every publish",
      slug: "schema-first-codegen",
      excerpt:
        "Hand-written API clients drifted from the real schema. Now every schema change ships a versioned SDK.",
      author: leoA,
      categories: [eng, product],
      readingTime: 6,
      featured: false,
      body: pmFromParagraphs([
        "Frontend developers kept losing hours debugging API shape changes. The fix was to make the schema the single source of truth.",
        { h: 2, text: "Semantic versioning, automatically" },
        "Every time a content model changes, Aether Studio diffs it against the previous release. Removing a field or changing its type is a major bump; adding an optional field is a minor bump.",
        {
          ul: [
            "Typed interfaces for every content type",
            "A fetch-based client with typed helpers",
            "A changelog that explains exactly what broke",
          ],
        },
      ]),
      published: true,
      changed: true,
      age: 5,
    },
    {
      title: "Preview links: our #1 support request, solved",
      slug: "preview-links",
      excerpt:
        "Every draft now gets a shareable, expiring preview URL that updates live as editors type.",
      author: mayaA,
      categories: [product],
      readingTime: 4,
      featured: false,
      body: pmFromParagraphs([
        "Marketing leads used to file a ticket every time they wanted to see a page before launch.",
        "Now any editor can generate a preview link from the editor toolbar, set how long it lives, and share it with stakeholders who never need an account.",
      ]),
      published: true,
      age: 3,
    },
    {
      title: "Designing a keyboard-first editor",
      slug: "keyboard-first-editor",
      excerpt:
        "Power editors lived on shortcuts in their old tools. We built a command palette and slash commands for every action.",
      author: rakeshA,
      categories: [product, eng],
      readingTime: 5,
      featured: true,
      body: pmFromParagraphs([
        "Press ⌘K anywhere in Aether Studio and you can jump to any entry, create content, publish or share a preview.",
        { h: 2, text: "Slash commands" },
        "Type / inside any rich-text field to insert headings, lists, quotes, code blocks and dividers without touching the mouse.",
      ]),
      published: false,
      age: 1,
    },
    {
      title: "How our content team ships three times faster",
      slug: "shipping-3x-faster",
      excerpt:
        "Previews and scheduled releases removed developers from the publishing loop.",
      author: mayaA,
      categories: [culture],
      readingTime: 7,
      featured: false,
      body: pmFromParagraphs([
        "Before Aether Studio, every launch needed a developer to deploy. Now marketing bundles changes into a release, schedules it, and webhooks rebuild the site automatically.",
      ]),
      published: false,
      age: 0.2,
    },
  ];
  const postIds: string[] = [];
  for (const p of posts) {
    const { published, changed, age, ...data } = p;
    postIds.push(
      await entry(
        "post",
        { ...data, cover: null, date: daysAgo(age).slice(0, 10) },
        {
          published,
          changed,
          age,
          by:
            data.author === mayaA
              ? "maya"
              : data.author === leoA
                ? "leo"
                : "rakesh",
        },
      ),
    );
  }

  const release = await one(
    `INSERT INTO releases (project_id, name, description, scheduled_at, status, created_by)
     VALUES ($1, 'Product week launch', 'Keyboard-first editor post + team story, going live together.', now() + interval '1 day', 'scheduled', $2) RETURNING id`,
    [blog.id, users.maya],
  );
  await q(
    "INSERT INTO release_entries (release_id, entry_id) VALUES ($1,$2), ($1,$3)",
    [release.id, postIds[3], postIds[4]],
  );
  await q(
    `INSERT INTO releases (project_id, name, description, status, created_by) VALUES ($1, 'Q1 refresh', 'Category pages and author bios.', 'draft', $2)`,
    [blog.id, users.leo],
  );

  const actions = [
    "entry.published",
    "entry.created",
    "preview.created",
    "entry.published",
    "release.scheduled",
  ];
  const who = [users.rakesh, users.maya, users.leo];
  for (let d = 13; d >= 0; d--) {
    const n = 1 + ((d * 7) % 5);
    for (let i = 0; i < n; i++) {
      await q(
        `INSERT INTO activity (project_id, user_id, action, target, created_at) VALUES ($1,$2,$3,$4,$5)`,
        [
          blog.id,
          who[(d + i) % 3],
          actions[(d + i) % actions.length],
          posts[(d + i) % posts.length].title,
          daysAgo(d, i * 2 + 1),
        ],
      );
    }
  }

  // ── Project 2: marketing site ───────────────────────────────────────────
  const mkt = await createProject(users.maya, {
    name: "Aether Marketing Site",
    description: "Landing pages and campaigns for aether.studio.",
    template: "marketing",
  });
  await q(
    `INSERT INTO project_members (project_id, user_id, role) VALUES ($1,$2,'admin')`,
    [mkt.id, users.rakesh],
  );
  const mtypes = Object.fromEntries(
    (await loadTypes(mkt.id)).map((t) => [t.api_id, t]),
  );
  const testimonial = await one(
    `INSERT INTO entries (project_id, type_id, data, published_data, status, published_at, created_by, updated_by)
     VALUES ($1,$2,$3,$3,'published',now(),$4,$4) RETURNING id`,
    [
      mkt.id,
      mtypes.testimonial.id,
      {
        quote: "We cut our publishing time from days to minutes.",
        author: "Dana Ortiz",
        company: "Northwind",
        rating: 5,
      },
      users.maya,
    ],
  );
  await q(
    `INSERT INTO entries (project_id, type_id, data, status, created_by, updated_by) VALUES ($1,$2,$3,'draft',$4,$4)`,
    [
      mkt.id,
      mtypes.landingPage.id,
      {
        title: "Spring launch",
        slug: "spring-launch",
        headline: "Content that ships itself",
        theme: "brand",
        ctaLabel: "Start free",
        hero: null,
        testimonials: [testimonial.id],
        body: pmFromParagraphs([
          "Edit together, preview anywhere, publish on schedule.",
        ]),
      },
      users.maya,
    ],
  );
  await q(
    `INSERT INTO entries (project_id, type_id, data, published_data, status, published_at, created_by, updated_by)
           VALUES ($1,$2,$3,$3,'published',now(),$4,$4)`,
    [
      mkt.id,
      mtypes.announcement.id,
      {
        message: "Aether Studio 2.0 is here →",
        link: "/blog/2-0",
        active: true,
      },
      users.maya,
    ],
  );

  const keys = await q(
    "SELECT name, token, kind FROM api_keys WHERE project_id = $1",
    [blog.id],
  );
  console.log("\n✅ Seed complete\n");
  console.log(`Demo accounts (password: ${DEMO_PASSWORD}):`);
  for (const u of USERS) console.log(`  • ${u.email}`);
  console.log(`\nProject "Aether Journal" (slug: ${blog.slug}) API keys:`);
  for (const k of keys) console.log(`  • ${k.name} [${k.kind}]: ${k.token}`);
  await pool.end();
}

main().catch(async (err) => {
  console.error(err);
  await pool.end();
  process.exit(1);
});
