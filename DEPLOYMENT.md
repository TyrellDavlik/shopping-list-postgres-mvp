# Проверка развёртывания

- [Публичный репозиторий](https://github.com/TyrellDavlik/shopping-list-postgres-mvp)
- [Развёрнутое приложение](https://shopping-list-mvp.onrender.com/)
- [Проверенный и развёрнутый коммит](https://github.com/TyrellDavlik/shopping-list-postgres-mvp/commit/cc1c0aa3722e41be6ba95d801099e3908ee3081f)

3 декабря 2026 года Render показал состояние Live для коммита `cc1c0aa3722e41be6ba95d801099e3908ee3081f`. Отдельная PostgreSQL `shopping-list-training` перешла в состояние Available. Blueprint подключает сервис по внутреннему адресу и закрывает для БД внешний доступ.

| HTTPS-запрос без входа | Результат |
| --- | --- |
| `GET /healthz` | 200, тело `ok` |
| `GET /` | 401, запрос HTTP Basic |
| `GET /items/1` | 401, запрос HTTP Basic |
| `POST /items` | 401, запрос HTTP Basic |

Перед первой публикацией Gitleaks проверил подготовленные файлы и все два коммита. Срабатываний не было. GitHub подтвердил, что репозиторий публичный и `main` содержала проверенный SHA на момент деплоя.

Повтор создания, просмотра, изменения и ошибок ввода по HTTPS после входа остался открытым. Автоматизация Windows остановилась на диалоге входа Chrome, поскольку не смогла подтвердить текущий URL. Для проверки уполномоченный участник берёт данные HTTP Basic из настроек Environment сервиса Render, затем выполняет сценарии из README. Пароль передаётся проверяющему отдельно через закрытый канал. Результаты тех же сценариев с локальной PostgreSQL приведены в [CHECKS.md](https://github.com/TyrellDavlik/shopping-list-postgres-mvp/blob/cc1c0aa3722e41be6ba95d801099e3908ee3081f/CHECKS.md).
