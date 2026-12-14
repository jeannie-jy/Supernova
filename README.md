# Supernova
一个 AI Native 互动游戏平台：玩家可以发现并游玩由社区发布的互动游戏；创作者可以通过自然语言创意和多模态素材，与 AI Agent 协作生成可发布、可游玩的互动游戏。

首版需求、系统架构和验收标准见 [产品与系统设计](./memory-bank/design-document.md)，选型理由见 [技术栈](./memory-bank/tech-stack.md)。

## 本地启动

启动 Docker Desktop 后，在仓库根目录运行以下命令。

```powershell
Copy-Item .env.example .env
docker compose up --build --wait
docker compose ps
```

已配置本地参数时，沿用现有的 `.env`。Web 位于 [localhost:3000](http://localhost:3000)，游戏运行域位于 [localhost:8080](http://localhost:8080)，Mailpit 收件箱位于 [localhost:8025](http://localhost:8025)。MinIO 的 API 端口为 9000，控制台端口为 9001。Worker 的健康检查执行 PostgreSQL 查询。
