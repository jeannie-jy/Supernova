import { requireUser } from "../../src/auth/session";
import { logout } from "../login/actions";

export default async function CreatePage() {
  const user = await requireUser("/create");

  return (
    <main>
      <h1>Create</h1>
      <p>{user.displayName}</p>
      <form action={logout}><button type="submit">退出登录</button></form>
    </main>
  );
}
