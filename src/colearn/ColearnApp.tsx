import { getApiOrigin } from "./env";
import { useAuth } from "./hooks/useAuth";
import { AuthPage } from "./pages/AuthPage";
import { RoomsPage } from "./pages/RoomsPage";
import { SessionPage } from "./pages/SessionPage";
import type { StudyRoom } from "./types";
import { useCallback, useState } from "react";

type AppView = { name: "auth" } | { name: "rooms" } | { name: "session"; room: StudyRoom };

function initialViewFromStorage(): AppView {
  try {
    const raw = localStorage.getItem("colearn_auth");
    if (raw) {
      const p = JSON.parse(raw) as { user?: { id?: string } };
      if (p?.user?.id) return { name: "rooms" };
    }
  } catch {
    /* ignore */
  }
  return { name: "auth" };
}

export function ColearnApp() {
  const [apiOrigin, setApiOrigin] = useState(() => getApiOrigin());
  const auth = useAuth(apiOrigin);
  const [view, setView] = useState<AppView>(initialViewFromStorage);

  const onLoggedIn = useCallback(() => {
    setView({ name: "rooms" });
  }, []);

  const onLogout = useCallback(() => {
    auth.logout();
    setView({ name: "auth" });
  }, [auth]);

  if (!auth.user) {
    return (
      <AuthPage
        apiOrigin={apiOrigin}
        onApiOriginChange={setApiOrigin}
        onLoggedIn={onLoggedIn}
        login={auth.login}
        register={auth.register}
      />
    );
  }

  if (view.name === "session") {
    return (
      <SessionPage
        apiOrigin={apiOrigin}
        accessToken={auth.accessToken}
        user={auth.user}
        studyRoom={view.room}
        onLeaveSession={() => setView({ name: "rooms" })}
      />
    );
  }

  return (
    <RoomsPage
      apiOrigin={apiOrigin}
      onApiOriginChange={setApiOrigin}
      token={auth.accessToken}
      user={auth.user}
      onOpenSession={room => setView({ name: "session", room })}
      onLogout={onLogout}
    />
  );
}

export default ColearnApp;
