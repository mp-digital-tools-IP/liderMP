import { opportunityConfig } from "./store.mjs";

const courses =
  "https://mospolytech.ru/povyshenie-kvalifikacii-i-professionalnaya-perepodgotovka/courses/";
// The official shop has a single catalogue page and no product detail routes.
const shop = "https://store.mospolytech.ru/#";

// Points and quotas belong to the simulation. The university pages describe the
// courses and products, not their participation in the Club.
const examples = [
  {
    id: "demo-dpo-speaking",
    category: "dpo",
    title: "Ораторское мастерство и навыки ведения переговоров",
    description:
      "Онлайн, 32 часа. Подготовка публичного выступления и практика переговоров.",
    outcome:
      "Подготовите текст выступления, отработаете дикцию и паузы, потренируетесь удерживать внимание аудитории.",
    source: courses + "oratorskoe-masterstvo-i-navyki-vedeniya-peregovorov/",
    cost: 10000,
    quota: 12,
  },
  {
    id: "demo-dpo-design",
    category: "dpo",
    title: "Графический дизайн рекламных и арт-объектов",
    description:
      "Онлайн, 64 часа. Проектирование объектов для выставок, городской среды и рекламы.",
    outcome:
      "Научитесь разбирать бриф, разрабатывать концепцию и учитывать материалы и технологию производства при проектировании объекта.",
    source: courses + "graficheskiy-dizayn-reklamnykh-i-art-obektov/",
    cost: 15000,
    quota: 8,
  },
  {
    id: "demo-dpo-english",
    category: "dpo",
    title: "Базовый технический английский язык",
    description:
      "Смешанный формат, 50 часов. Английский для общения на технические темы.",
    outcome:
      "Расширите профессиональный словарь и потренируетесь использовать технические термины в разговоре с коллегами.",
    source: courses + "bazovyy-tekhnicheskiy-angliyskiy-yazyk/",
    cost: 12000,
    quota: 10,
  },
  {
    id: "demo-merch-sweatshirt",
    category: "merch",
    title: "Свитшот с вышивкой",
    description:
      "Свитшот из коллекции Московского Политеха. В учебной заявке можно выбрать одну вещь своего размера.",
    source: shop + "bx_3966226736_916_56ddee972a037fec64b97f79fd858689",
    cost: 6000,
    quota: 15,
  },
  {
    id: "demo-merch-tshirt",
    category: "merch",
    title: "Футболка с принтом",
    description:
      "Футболка из коллекции Московского Политеха. В учебной заявке можно выбрать одну вещь своего размера.",
    source: shop + "bx_3966226736_918_e1339c8a6052f70164f727877c972c98",
    cost: 4000,
    quota: 25,
  },
];

export function addCatalog(db) {
  const demoStudent = db
    .prepare("SELECT 1 FROM people WHERE id=? AND name=?")
    .get("student-1", "Александра Демонстрационная");
  if (!demoStudent)
    throw Error("Для учебного каталога нужны данные демонстрации");

  // Seed locally, without enqueuing CRM events or replacing edited offers.
  const find = db.prepare("SELECT * FROM opportunities WHERE id=?");
  const insert = db.prepare(
    `INSERT INTO opportunities
      (id, version, title, category, cost, quota, owner, description, status)
     VALUES (?, 1, ?, ?, ?, ?, ?, ?, 'PUBLISHED')`,
  );
  const configure = db.prepare(
    "INSERT INTO opportunity_config (opportunity, config) VALUES (?, ?)",
  );
  const saveVersion = db.prepare(
    "INSERT INTO opportunity_versions (opportunity, version, snapshot, created) VALUES (?, 1, ?, ?)",
  );
  db.exec("SAVEPOINT demo_catalog");
  try {
    for (const item of examples) {
      if (find.get(item.id)) continue;
      const merch = item.category === "merch";
      const config = {
        ...opportunityConfig(db, item.id),
        perMemberLimit: 1,
        questionLabel: merch ? "Желаемый размер" : "",
        questionRequired: merch,
        demoCatalog: { source: item.source, outcome: item.outcome },
      };
      insert.run(
        item.id,
        item.title,
        item.category,
        item.cost,
        item.quota,
        item.category,
        item.description,
      );
      configure.run(item.id, JSON.stringify(config));
      saveVersion.run(
        item.id,
        JSON.stringify({ ...find.get(item.id), config }),
        new Date().toISOString(),
      );
    }
    db.exec("RELEASE demo_catalog");
  } catch (error) {
    db.exec("ROLLBACK TO demo_catalog");
    db.exec("RELEASE demo_catalog");
    throw error;
  }
}
