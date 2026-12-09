import type { Dict } from '@anvilcrm/web-sdk'

/** The Russian texts of the public pages (the landing, /docs/custom) and of the demo. Paths, event kinds and code stay as they are. */
export const SITE_RU: Dict = {
  // the frame
  Events: 'События',
  Packages: 'Пакеты',
  FAQ: 'Вопросы',
  Docs: 'Документация',
  'Open the demo': 'Открыть демо',
  Footer: 'Подвал',
  'Docs: your own package': 'Документация: свой пакет',
  'Sign up': 'Регистрация',
  // the landing
  'Open source CRM core': 'Открытое ядро CRM',
  'A small core in Rust and React with people and companies built in, and everything else as packages you add to the build: tasks, invoices, notes, reports, and your own.':
    'Небольшое ядро на Rust и React со встроенными людьми и компаниями, а всё остальное — пакеты, которые вы добавляете в сборку: задачи, счета, заметки, отчёты и ваши собственные.',
  'Try the demo': 'Попробовать демо',
  'Build a package': 'Написать пакет',
  'The demo opens a workspace of your own with sample data · no sign-up · deleted after a day':
    'Демо открывает ваше собственное пространство с примерами данных · без регистрации · удаляется через сутки',
  'Your section': 'Ваш раздел',
  'Demo shop': 'Демо-магазин',
  '+ Package': '+ Пакет',
  'Search contacts, notes...': 'Поиск по контактам и заметкам...',
  'Your package': 'Ваш пакет',
  'Your code, your section': 'Ваш код, ваш раздел',
  'In this build:': 'В этой сборке:',
  'and whatever you add': 'и всё, что вы добавите',
  'How to add yours →': 'Как добавить свой →',
  'Why a core and packages': 'Зачем ядро и пакеты',
  'What goes wrong when a CRM is changed for every customer, and what AnvilCRM does instead.':
    'Что ломается, когда CRM переделывают под каждого клиента, и как AnvilCRM обходится без этого.',
  'A fork you can never update': 'Форк, который не обновить',
  'Changing the code of a CRM for one customer means every update of the CRM is a merge. Here your code lives in your own package.':
    'Если менять код CRM под одного клиента, каждое обновление CRM превращается в слияние. Здесь ваш код живёт в вашем пакете.',
  'Everything in one big codebase': 'Всё в одной большой кодовой базе',
  'The core knows only accounts, workspaces, roles and events. Contacts, notes and reports are packages like yours.':
    'Ядро знает только аккаунты, пространства, роли и события. Контакты, заметки и отчёты — такие же пакеты, как ваш.',
  'Modules that call each other': 'Модули, которые вызывают друг друга',
  'A module never imports another one. It publishes events, and any module may react to them.':
    'Модуль никогда не импортирует другой. Он публикует события, и любой модуль может на них ответить.',
  'Permissions bolted on later': 'Права, прикрученные потом',
  'A package declares its permissions and the roles that get them; the core checks them on every request.':
    'Пакет объявляет свои права и роли, которые их получают; ядро проверяет их в каждом запросе.',
  'A separate admin per feature': 'Отдельная админка на каждую функцию',
  'A package adds its pages to the shared admin of the installation, behind its own admin permissions.':
    'Пакет добавляет свои страницы в общую админку установки, под своими правами администратора.',
  'Screens that drift from the API': 'Экраны, отстающие от API',
  'The two halves of a package (a Cargo crate and a JSR package) are versioned and installed together.':
    'Две половины пакета (Cargo-крейт и JSR-пакет) версионируются и ставятся вместе.',
  'In the box': 'В комплекте',
  'A core that does the boring parts': 'Ядро берёт на себя рутину',
  'Accounts, sessions, workspaces, roles, permissions, the event outbox and the admin of the installation are done once, in the core.':
    'Аккаунты, сессии, пространства, роли, права, очередь событий и админка установки сделаны один раз — в ядре.',
  '1 binary': '1 бинарник',
  'the core and every module of the build: it migrates them all and serves the API and the app':
    'ядро и все модули сборки: он мигрирует их и отдаёт API и приложение',
  '5 packages':
    '5 пакетов',
  'agency, tasks, invoices, notes and reports ship as examples of the same contract yours uses':
    'агентство, задачи, счета, заметки и отчёты — примеры того же контракта, что и у вашего пакета',
  '2 halves': '2 половины',
  'a package is a Cargo crate for the API and a JSR package for the screens': 'пакет — это Cargo-крейт для API и JSR-пакет для экранов',
  'Modules talk through events': 'Модули общаются событиями',
  'A module writes an event in the same transaction as its data. The server delivers it to every module that subscribes; a handler that fails is logged and does not stop the others.':
    'Модуль пишет событие в той же транзакции, что и свои данные. Сервер доставляет его каждому подписанному модулю; упавший обработчик попадает в лог и не мешает остальным.',
  'The event outbox': 'Очередь событий',
  'workspace Demo shop · today': 'пространство «Демо-магазин» · сегодня',
  Time: 'Время',
  From: 'Откуда',
  Event: 'Событие',
  'Delivered to': 'Кому доставлено',
  Status: 'Статус',
  Delivered: 'Доставлено',
  'Failed, logged': 'Ошибка, в логе',
  'notes, reports': 'заметки, отчёты',
  reports: 'отчёты',
  'your package': 'ваш пакет',
  Reactions: 'Реакции',
  'When something happens, packages react': 'Когда что-то происходит, пакеты отвечают',
  'These run in the demo right now. Your package joins in with two methods: subscribes and on_event.':
    'Это работает в демо прямо сейчас. Ваш пакет подключается двумя методами: subscribes и on_event.',
  When: 'Когда',
  'A contact is added': 'Добавлен контакт',
  'Notes writes "Contact added: ..." into the workspace': 'Заметки пишут «Добавлен контакт: ...» в пространство',
  'Anything happens': 'Происходит что угодно',
  'Reports counts it into the activity of the workspace': 'Отчёты учитывают это в активности пространства',
  'A note is written': 'Написана заметка',
  'Reports counts it too, without knowing what a note is': 'Отчёты учитывают и её, не зная, что такое заметка',
  'Your event is published': 'Опубликовано ваше событие',
  'Every module that subscribes to it reacts, in order': 'Каждый подписанный модуль отвечает, по порядку',
  'One package': 'Один пакет',
  'What a package brings': 'Что приносит пакет',
  'Everything a feature needs travels with it, so adding a feature is adding a package.':
    'Всё, что нужно функции, едет вместе с ней, поэтому добавить функцию — значит добавить пакет.',
  'Tables and migrations': 'Таблицы и миграции',
  'SQL files of its own, numbered per package; the server runs them at start and checks that a migration that ran never changes.':
    'Свои SQL-файлы с нумерацией внутри пакета; сервер выполняет их при запуске и следит, чтобы выполненная миграция не менялась.',
  'module.action for the workspace (with default roles) and module.model.action for the admin of the installation.':
    'module.action для пространства (с ролями по умолчанию) и module.model.action для админки установки.',
  'An API': 'API',
  'Routes under /api/<id>, with the Scope extractor that knows the person, the workspace and what the role may do.':
    'Маршруты под /api/<id> с экстрактором Scope, который знает человека, пространство и что разрешено его роли.',
  Screens: 'Экраны',
  'Its own sidebar section, pages, dashboard widgets, admin pages and translations, from one defineModule call.':
    'Свой раздел бокового меню, страницы, виджеты, страницы админки и переводы — одним вызовом defineModule.',
  'Pick the packages': 'Выберите пакеты',
  'List the crates in the Cargo features of the binary and the JSR packages in modules.ts. The core orders them by their dependencies.':
    'Перечислите крейты в Cargo-фичах бинарника, а JSR-пакеты — в modules.ts. Ядро упорядочит их по зависимостям.',
  'One binary migrates every module, writes their permissions and serves the API; the site serves the app.':
    'Один бинарник мигрирует все модули, записывает их права и отдаёт API; сайт отдаёт приложение.',
  'Customers work at /app with the sections of every package, administrators at /app/admin.':
    'Клиенты работают в /app с разделами всех пакетов, администраторы — в /app/admin.',
  'Two halves of a package': 'Две половины пакета',
  'The notes package is the smallest one with every part: copy it to start yours.': 'Пакет заметок — самый маленький, в нём есть все части: скопируйте его, чтобы начать свой.',
  'The backend half': 'Серверная половина',
  'a Cargo crate on anvilcrm-sdk': 'Cargo-крейт на anvilcrm-sdk',
  'impl Module: id, migrations, permissions': 'impl Module: id, миграции, права',
  'routes under /api/<id>': 'маршруты под /api/<id>',
  'events out and in (subscribes, on_event)': 'события наружу и внутрь (subscribes, on_event)',
  'stats, demo data, admin permissions': 'счётчики, демо-данные, права админки',
  'The frontend half': 'Клиентская половина',
  'a JSR package on @anvilcrm/web-sdk': 'JSR-пакет на @anvilcrm/web-sdk',
  'defineModule: section, nav, routes': 'defineModule: раздел, меню, маршруты',
  'dashboard widgets': 'виджеты главной',
  'admin pages (useAdminCan)': 'страницы админки (useAdminCan)',
  'translations (English source, ru.ts)': 'переводы (исходник на английском, ru.ts)',
  'Read the guide': 'Читать руководство',
  'The packages of this repository link through the Cargo and pnpm workspaces; the JSR packages carry their own jsr.json.':
    'Пакеты этого репозитория связаны через workspace Cargo и pnpm; у JSR-пакетов свой jsr.json.',
  Questions: 'Вопросы',
  'Read the answer': 'Читать ответ',
  'Do I have to fork AnvilCRM to add a feature?': 'Нужно ли форкать AnvilCRM, чтобы добавить функцию?',
  'No. Write a package: a crate that implements Module and a JSR package made with defineModule. Add both to your build; the core stays untouched and updates as usual.':
    'Нет. Напишите пакет: крейт, реализующий Module, и JSR-пакет на defineModule. Добавьте оба в сборку; ядро остаётся нетронутым и обновляется как обычно.',
  'Can my package use the people and companies?':
    'Может ли мой пакет пользоваться людьми и компаниями?',
  'Yes: they belong to the core, so put foreign keys to contacts and contacts_companies and subscribe to their events (contacts.created, contacts.updated). A record of another package is linked as (link_kind, link_id), never by a foreign key.':
    'Да: они часть ядра, поэтому ставьте внешние ключи на contacts и contacts_companies и подписывайтесь на их события (contacts.created, contacts.updated). Запись другого пакета связывается парой (link_kind, link_id), а не внешним ключом.',
  'Where do the permissions of my package come from?': 'Откуда берутся права моего пакета?',
  'From the package itself: permissions() names them and the roles that get them by default; admin_permissions() names those of the admin. The server writes them at every start.':
    'Из самого пакета: permissions() называет их и роли, получающие их по умолчанию; admin_permissions() — права админки. Сервер записывает их при каждом запуске.',
  'What happens to a page if its backend is not in the build?': 'Что будет со страницей, если её серверной части нет в сборке?',
  'The cabinet hides it: the app asks /api/modules which modules the server runs and shows only their screens.':
    'Кабинет её скроет: приложение спрашивает /api/modules, какие модули запущены на сервере, и показывает только их экраны.',
  'What does the stack look like?': 'На чём это сделано?',
  'Rust (axum and sqlx, no ORM) with Postgres for the API, React with TanStack Router and Query for the app, the shared admin of the lab for /app/admin.':
    'Rust (axum и sqlx, без ORM) с Postgres для API, React с TanStack Router и Query для приложения, общая админка лаборатории для /app/admin.',
  'See it running': 'Посмотрите в работе',
  'The demo gives you a workspace with contacts and notes. Add a contact and watch the notes package react.':
    'Демо даёт вам пространство с контактами и заметками. Добавьте контакт и посмотрите, как ответит пакет заметок.',
  'Or build your own package →': 'Или напишите свой пакет →',
  'Analytical Engines Ltd': 'Analytical Engines Ltd',
  New: 'Новый',
  'Call the supplier on Friday': 'Позвонить поставщику в пятницу',
  'Iron Man · pinned': 'Iron Man · закреплена',
  'Contact added: Ada Lovelace': 'Добавлен контакт: Ada Lovelace',
  'Contacts: 8': 'Контактов: 8',
  'Activity this week: 14': 'Активность за неделю: 14',
  'PDF report': 'Отчёт в PDF',
  Download: 'Скачать',
  Deals: 'Сделки',
  'your crate + your JSR package': 'ваш крейт + ваш JSR-пакет',
  'Won this month': 'Выиграно за месяц',
  'a widget of your package': 'виджет вашего пакета',
  // the docs
  'How a package plugs into AnvilCRM': 'Как пакет подключается к AnvilCRM',
  'YOUR PACKAGE': 'ВАШ ПАКЕТ',
  'YOUR BUILD': 'ВАША СБОРКА',
  'Your own package': 'Свой пакет',
  'Extend AnvilCRM without touching its code: a Cargo crate for the API and a JSR package for the screens. The example is a small "deals" package; the notes package of the repository is a complete one to copy.':
    'Расширяйте AnvilCRM, не трогая его код: Cargo-крейт для API и JSR-пакет для экранов. Пример — небольшой пакет «deals» (сделки); пакет заметок в репозитории — полный образец для копирования.',
  Interactive: 'Интерактивно',
  'How a package plugs in': 'Как подключается пакет',
  'Pick a step, or a box of the diagram: the parts it touches light up and its code is below.':
    'Выберите шаг или блок схемы: подсветятся части, которых он касается, а ниже будет его код.',
  Steps: 'Шаги',
  'Step {n} of {total}': 'Шаг {n} из {total}',
  Back: 'Назад',
  Next: 'Дальше',
  Play: 'Показ',
  Pause: 'Пауза',
  'The whole guide': 'Всё руководство',
  'The same steps one after another, to read from the top or to copy from.': 'Те же шаги подряд — чтобы прочитать с начала или скопировать.',
  'Rules of a package': 'Правила пакета',
  'Every table has workspace_id with ON DELETE CASCADE and every query filters by it. Foreign keys only to the core tables (people and companies included), never to another module. Permission codes and event kinds start with the module id. Another module is reached only through its events and loose links.':
    'У каждой таблицы есть workspace_id с ON DELETE CASCADE, и каждый запрос фильтрует по нему. Внешние ключи — только на таблицы ядра (включая людей и компании), никогда на другой модуль. Коды прав и типы событий начинаются с id модуля. До другого модуля можно дотянуться только через его события и свободные ссылки.',
  'See the packages at work': 'Посмотрите пакеты в работе',
  'The demo runs contacts, notes and reports: add a contact and the notes package writes a note about it.':
    'В демо работают контакты, заметки и отчёты: добавьте контакт, и пакет заметок напишет о нём заметку.',
  'Your crate': 'Ваш крейт',
  'The binary': 'Бинарник',
  Migrations: 'Миграции',
  'per module, checked': 'по модулям, с проверкой',
  'written at every start': 'записываются при запуске',
  'Scope checks the role': 'Scope проверяет роль',
  'your tables': 'ваши таблицы',
  'Event outbox': 'Очередь событий',
  'Other modules': 'Другие модули',
  'demo_data of each module': 'demo_data каждого модуля',
  'Your JSR package': 'Ваш JSR-пакет',
  'Cabinet /app': 'Кабинет /app',
  'your section, pages, widgets': 'ваш раздел, страницы, виджеты',
  'Admin /app/admin': 'Админка /app/admin',
  'your admin pages': 'ваши страницы админки',
  'Create the crate': 'Создайте крейт',
  'The backend half is a Cargo crate that depends on anvilcrm-sdk only. It implements Module; everything but id has a default, so a module writes only what it brings.':
    'Серверная половина — Cargo-крейт, который зависит только от anvilcrm-sdk. Он реализует Module; у всего, кроме id, есть значение по умолчанию, так что модуль пишет только то, что приносит.',
  'Add the tables': 'Добавьте таблицы',
  'SQL files of the package, numbered per package. At start the server runs the new ones in a transaction and refuses to start if a migration that already ran was changed.':
    'SQL-файлы пакета с нумерацией внутри пакета. При запуске сервер выполняет новые в транзакции и не запустится, если уже выполненную миграцию изменили.',
  'Name the permissions': 'Назовите права',
  'Workspace permissions are module.action with the roles that get them by default; admin permissions are module.model.action for the admin of the installation. The server writes both at every start.':
    'Права пространства — module.action с ролями по умолчанию; права админки — module.model.action для админки установки. Сервер записывает и те и другие при каждом запуске.',
  'Serve the API': 'Отдайте API',
  'The router is mounted at /api/deals. The Scope extractor gives the person, the workspace of the request and its permissions; the event is written in the same transaction as the data.':
    'Маршрутизатор монтируется в /api/deals. Экстрактор Scope даёт человека, пространство запроса и его права; событие пишется в той же транзакции, что и данные.',
  'React to other modules': 'Отвечайте другим модулям',
  'A module never calls another one. It names the events it wants; the server delivers each one from the outbox to every subscriber, in module order; a handler that fails is logged and does not stop the others.':
    'Модуль никогда не вызывает другой. Он называет нужные события; сервер доставляет каждое из очереди всем подписчикам в порядке модулей; упавший обработчик попадает в лог и не мешает остальным.',
  'Fill the demo': 'Наполните демо',
  '"Try the demo" on the landing makes a workspace for the visitor and asks every module for sample data, in module order, inside one transaction.':
    '«Попробовать демо» на главной создаёт пространство для посетителя и просит у каждого модуля примеры данных — по порядку модулей, в одной транзакции.',
  'Add it to the build': 'Добавьте в сборку',
  'The binary lists its modules: one optional dependency, one Cargo feature and one line. A module needs only the core, so any set of modules builds; the server refuses a module with a foreign key to a table of another module.':
    'Бинарник перечисляет свои модули: одна необязательная зависимость, одна Cargo-фича и одна строка. Модулю нужно только ядро, поэтому собирается любой набор модулей; сервер не примет модуль с внешним ключом на таблицу другого модуля.',
  'Write the screens': 'Напишите экраны',
  "The frontend half is a JSR package made with defineModule. It gets its own sidebar section: its entries never mix with the core's or another package's. Texts are English; the translations come with the package.":
    'Клиентская половина — JSR-пакет на defineModule. У неё свой раздел бокового меню: её пункты не смешиваются с пунктами ядра или другого пакета. Тексты на английском, переводы едут вместе с пакетом.',
  'Add admin pages': 'Добавьте страницы админки',
  'Pages for the administrators of the installation go into admin of defineModule. They open inside the shared admin, and only for people with the admin permission the crate named.':
    'Страницы для администраторов установки задаются в admin у defineModule. Они открываются внутри общей админки и только у тех, у кого есть право админки, названное крейтом.',
  'Register and run': 'Подключите и запустите',
  'One line in modules.ts adds the screens. Start the server: it migrates deals, writes its permissions, and the cabinet shows the Sales section to every role with deals.read.':
    'Одна строка в modules.ts добавляет экраны. Запустите сервер: он мигрирует deals, запишет права, и кабинет покажет раздел Sales каждой роли с deals.read.',
  Copied: 'Скопировано',
  Copy: 'Копировать',
  // the demo
  'Open the demo?': 'Открыть демо?',
  'You are signed in as {name}. The demo signs you out and opens a workspace with sample data.':
    'Вы вошли как {name}. Демо выполнит выход и откроет пространство с примерами данных.',
  'Back to my workspace': 'Вернуться в моё пространство',
  'The demo': 'Демо',
  'The demo is off on this installation.': 'На этой установке демо выключено.',
  'The demo could not start.': 'Не удалось запустить демо.',
  'Opening the demo…': 'Открываем демо…',
  'Back to the home page': 'На главную',
  'This is a demo workspace of your own: change anything, it is deleted after a day.':
    'Это ваше собственное демо-пространство: меняйте что угодно, через сутки оно удалится.',
}
