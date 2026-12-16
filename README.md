# ESEP Web

Веб-клиент [финансовой платформы ESEP](https://github.com/Bakhyzh/esep-api) на **React 19, TypeScript и Vite**. Пользователь открывает счета в KZT, USD и EUR, переводит деньги и сверяет операции с историей. Оператор пополняет счета в отдельном разделе. Все данные и средства в демо синтетические.

[Запуск](#запуск) · [Демо по ролям](#демо-по-ролям) · [Восстановление операции](#если-ответ-потерялся) · [Тесты](#проверки) · [Архитектура системы](https://github.com/Bakhyzh/esep-api/blob/main/docs/interview-preparation/02_SYSTEM_ARCHITECTURE.md)

## Запуск

### Стенд уже настроен

Запустите Docker Desktop. Из корня `esep-web` перейдите в соседний репозиторий API.

```sh
cd ../esep-api
python3 scripts/demo.py resume
python3 scripts/demo.py access
curl -fsS http://localhost:28081/ready
```

На компьютере с Docker откройте [ESEP](http://localhost:28081/) → **RU** → [Войти](http://localhost:28081/#/login) → **Перейти ко входу**. Названия кнопок ниже приведены для русского интерфейса. Команда `access` показывает только путь к закрытому файлу `esep-api/.platform-lab/showcase/ESEP-access.txt`. Закройте его перед демонстрацией экрана.

### Первая установка

Нужны Git, Python 3, Bash и Docker с Compose v2. Выполните команды в пустом каталоге. Скрипт API собирает Web внутри Docker и настраивает Keycloak, тестовую почту, пользователей и начальные операции.

```sh
git clone https://github.com/Bakhyzh/esep-api.git
git clone https://github.com/Bakhyzh/esep-web.git
cd esep-api
python3 scripts/demo.py up --web ../esep-web
python3 scripts/demo.py access
curl -fsS http://localhost:28081/ready
```

Для точного воспроизведения версии Web, которую проверяет CI платформы, используйте [инструкцию с закреплённым коммитом](https://github.com/Bakhyzh/esep-api#первая-установка). Обычный запуск демо не требует отдельного сервера Vite.

### Обновление и остановка

Команды выполняются из `esep-api`. После изменения исходников Web нужно пересобрать образ. Команда `resume` повторно запускает сохранённые контейнеры.

| Задача | Команда |
|---|---|
| Обновить Web на запущенном стенде | `python3 scripts/demo.py web-update --web ../esep-web` |
| Применить настройки регистрации и темы в существующем Keycloak | `python3 scripts/demo.py registration` |
| Посмотреть состояние приложения | `python3 scripts/demo.py status` |
| Остановить приложение с сохранением томов | `python3 scripts/demo.py stop` |

В режиме `--artifacts` контейнер читает локальную папку `dist`. Для такого стенда используйте `python3 scripts/demo.py up --artifacts --web ../esep-web` с подготовленными JAR и образами. Команды `npm run build` и `npm run check` перезаписывают `dist`. На таком стенде выполняйте их в отдельной рабочей копии, чтобы сохранить параметры авторизации демо.

## Демо по ролям

Переключатель **RU / EN** сохраняет язык при перезагрузке. Для смены пользователя выйдите через меню профиля или используйте отдельный профиль браузера. Две вкладки одного профиля могут использовать общую сессию Keycloak.

| Кто | Что сделать | Что проверить |
|---|---|---|
| `alice` и `bob` | Откройте [Счета](http://localhost:28081/#/accounts) → карточку KZT → «Реквизиты». Запишите ID счетов и начальные остатки | У каждой валюты свой остаток. Для перевода используйте ID из реквизитов счёта |
| `operator` · ADMIN | Откройте [Администрирование](http://localhost:28081/#/admin). Введите ID счёта Alice, проверьте KZT, введите `1000` и подтвердите | Появится ID пополнения. Источник средств — системный счёт KZT. Личный кошелёк оператора доступен отдельно |
| `alice` · USER | Проверьте пополнение в [Истории](http://localhost:28081/#/history). С карточки KZT нажмите «Перевод», укажите счёт Bob и `125,4321`. Сверьте источник и подтвердите | При единственном выполнении сценария остаток Alice увеличится на **874,5679 KZT** относительно начального |
| `bob` · USER | Откройте последнюю операцию и колокольчик | Поступило **125,4321 KZT**. ID перевода совпадает с ID в истории Alice |
| `alice` · USER | Откройте [Аналитику](http://localhost:28081/#/analytics), выберите KZT и период перевода | Расходы учитывают исходящий перевод. Из «Топа переводов» можно открыть детали. Отчёт и уведомления могут обновиться чуть позже истории |

Детали доступны также из недавних операций и истории. [Компонент OperationLink](src/components/OperationLink.tsx) запрашивает `GET /api/transactions/{id}` при открытии. Ledger проверяет, что пользователь участвовал в операции или имеет роль ADMIN.

### Регистрация и первый счёт

1. В приватном окне откройте [регистрацию](http://localhost:28081/#/register). Введите логин без `@` и отдельно вымышленный адрес, например `dana@example.invalid`. Укажите имя и фамилию. **Подтверждение придёт во встроенный тестовый ящик.** Внешняя доставка отключена.
2. В той же вкладке нажмите «Подтвердить тестовую почту» и задайте пароль. Keycloak выдаст единственную клиентскую роль `esep-api/USER`.
3. Дождитесь синхронизации профиля. На экране «У вас пока нет счетов» нажмите «Открыть счёт». По умолчанию выбран KZT. В профиле видны имя и введённая почта. У старых профилей с техническим адресом остаётся подпись «Тестовый ящик».
4. Выйдите и войдите снова по логину или почте. Проверьте прежние ID профиля и счёта. При ошибке синхронизации воспользуйтесь кнопкой повтора.

[Подробнее о регистрации и OIDC](OIDC_LOCAL.md) · [Тема Keycloak и тестовая почта](https://github.com/Bakhyzh/esep-api/tree/main/infrastructure/showcase)

## Если ответ потерялся

**Вернитесь в исходную вкладку.** Для перевода выберите «Проверить статус перевода» на странице счетов. Для пополнения откройте «Администрирование» → «Проверить статус».

```mermaid
sequenceDiagram
    actor U as Пользователь
    participant W as ESEP Web
    participant L as Ledger через Gateway
    U->>W: Подтвердить операцию
    W->>W: Сохранить ключ и реквизиты в sessionStorage
    W->>L: POST с Idempotency-Key
    L->>L: Зафиксировать операцию и обе проводки
    L--xW: Ответ 201 потерян
    U->>W: Перезагрузить вкладку и проверить статус
    W->>L: GET /api/transactions/by-key с исходным ключом
    alt Операция видна автору
        L-->>W: 200 и проводки
        W->>W: Сверить сумму, счета и статус
        W-->>U: Показать результат
    else Результат пока неизвестен
        L-->>W: 204
        W-->>U: Сохранить ключ и предложить повторную проверку
    end
```

`204` не доказывает отмену. При повторной отправке сохраните тот же ключ и те же реквизиты. Изменённый запрос с занятым ключом получает `422`. Закрытие вкладки может удалить черновик. В этом случае сначала сверьте историю.

## Как устроен клиент

| Задача | Где смотреть | Решение |
|---|---|---|
| Маршруты и состояние | [App](src/App.tsx), [useApi](src/lib/useApi.ts) | HashRouter, форма перевода поверх текущей страницы, отмена устаревших запросов и обновление после записи |
| Вход | [oidc.ts](src/auth/oidc.ts), [OidcAuthProvider](src/auth/OidcAuthProvider.tsx), [identityReady](src/auth/identityReady.ts) | Authorization Code + PKCE S256, токен в памяти, ожидание готовности Ledger, Analytics и Notification |
| Язык и профиль | [i18n](src/lib/i18n.ts), [словарь](src/lib/messages.ts), [profile](src/lib/profile.ts) | Сохранение языка в `localStorage`, передача `ui_locales` в Keycloak, локальные даты и валюты |
| Деньги | [decimal](src/lib/decimal.ts), [format](src/lib/format.ts), [клиент API](src/api/client.ts) | Сумма `125,4321` уходит как строка `"125.4321"`. Для расчётов используются целые единицы 1/10 000 и BigInt |
| Запись и восстановление | [TransferPage](src/pages/TransferPage.tsx), [AdminPage](src/pages/AdminPage.tsx), [контракты](src/api/esep.ts) | Блокировка двойного нажатия, отдельные черновики [перевода](src/lib/pendingTransfer.ts) и [пополнения](src/lib/pendingDeposit.ts) для API и профиля |
| Отчёты и ошибки | [AnalyticsPage](src/pages/AnalyticsPage.tsx), [ChartTooltip](src/components/ChartTooltip.tsx), [errors](src/lib/errors.ts) | Recharts использует числовые координаты, подсказки показывают исходные суммы. Текст ошибки выбирается по коду API |

Витрина использует `http://localhost:28081` и Keycloak на `http://localhost:28180`. Параметры `VITE_*` попадают в клиентскую сборку. Не помещайте в них секреты. Самостоятельная регистрация включается только для локального демо. Сборка GitHub Pages и режим старого монолита используют другую конфигурацию.

## Проверки

Для локальных тестов нужны Node.js 24 и npm. Из корня `esep-web` выполните

```sh
npm ci
npm run check
npm audit --audit-level=high
npx playwright install chromium
```

`npm run check` выполняет Oxlint, Vitest, проверку TypeScript и сборку Vite. В проверенной версии прошли **50 тестов Vitest**. Браузерные сценарии запускайте по одному из соседнего `esep-api` при работающем демо.

| Команда | Реальная проверка | Изменение данных |
|---|---|---|
| `python3 scripts/demo.py ui` | [Вход Alice, смена языка, валидация суммы, детали и мобильная навигация](e2e/showcase.spec.ts) | Без денежных операций |
| `python3 scripts/demo.py signup-test` | [Раздельные логин и почта, подтверждение, повторные входы по обоим полям и сохранность счёта](e2e/showcase-registration.spec.ts) | Создаёт пользователя и KZT-счёт |
| `python3 scripts/demo.py money-test` | [Потеря ответа после записи, проверка ролей, повтор и сверка обеих историй](e2e/showcase-money.spec.ts) | Каждый запуск пополняет Alice на 1 000 KZT и переводит Bob 125,4321 KZT |

Отдельный [сквозной тест платформы](e2e/platform.spec.ts) обрывает ответ после реального HTTP 201 при переводе и проверяет восстановление с единственным POST. [Результаты тестов API и k6](https://github.com/Bakhyzh/esep-api/blob/main/docs/interview-preparation/13_TESTING_AND_PERFORMANCE.md) описывают нагрузку на сервер. Время отрисовки интерфейса в них не измерялось.

## Наблюдаемость и планы

Из `esep-api` запустите `python3 scripts/demo.py monitor` и `python3 scripts/demo.py monitor-status`. В [Grafana](http://localhost:23000/d/esep-platform/esep-e28094-actual-platform-telemetry) откройте **ESEP — actual platform telemetry**. Пароль отдельного Viewer находится в закрытом файле доступов. Роль ADMIN в ESEP не открывает Grafana. [Prometheus](http://localhost:29090/targets) проверяет девять целей. Перед остановкой демо выполните `python3 scripts/demo.py monitor-stop`.

В [плане развития](https://github.com/Bakhyzh/esep-api/blob/main/docs/interview-preparation/19_IMPROVEMENT_ROADMAP.md) остаются полное управление пользователями, возвраты, денежные лимиты, выписка, CSV/PDF и казахский язык. Для интерфейса отдельно нужны проверки Safari, Android и экранных дикторов.

[GitHub Actions](https://github.com/Bakhyzh/esep-web/actions) · [OpenAPI Ledger](https://github.com/Bakhyzh/esep-api/blob/main/services/ledger-service/contracts/ledger-api.openapi.json) · [Postman](https://github.com/Bakhyzh/esep-api/blob/main/postman/esep-showcase.postman_collection.json) · [Разбор клиентского кода](https://github.com/Bakhyzh/esep-api/blob/main/docs/interview-preparation/12_FRONTEND.md)
