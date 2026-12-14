import { requireUser } from "../../src/auth/session";
import { logout } from "../login/actions";

export default async function MyGamesPage() {
  const user = await requireUser("/my-games");

  return (
    <main>
      <h1>我的作品</h1>
      <p>{user.displayName}</p>
      <form action={logout}><button type="submit">退出登录</button></form>
    </main>
  );
}
