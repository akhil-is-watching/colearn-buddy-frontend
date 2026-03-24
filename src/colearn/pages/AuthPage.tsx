import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatAuthError } from "../hooks/useAuth";
import { useState, type FormEvent } from "react";

export interface AuthPageProps {
  apiOrigin: string;
  onApiOriginChange: (v: string) => void;
  onLoggedIn: () => void;
  login: (username: string, pin: string) => Promise<void>;
  register: (username: string, pin: string) => Promise<void>;
}

export function AuthPage({ apiOrigin, onApiOriginChange, onLoggedIn, login, register }: AuthPageProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (username.trim().length < 2) {
      setError("Username must be at least 2 characters.");
      return;
    }
    if (!/^\d{4}$/.test(pin)) {
      setError("PIN must be exactly 4 digits.");
      return;
    }
    setBusy(true);
    try {
      if (mode === "login") {
        await login(username, pin);
      } else {
        await register(username, pin);
      }
      onLoggedIn();
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-md space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Colearn Buddy</h1>
        <p className="text-muted-foreground text-sm mt-1">Sign in with username and 4-digit PIN (see FRONTEND_INTEGRATION.md).</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>API origin</CardTitle>
          <CardDescription>Same host as Nest (default port 3000).</CardDescription>
        </CardHeader>
        <CardContent>
          <Input
            className="font-mono text-sm"
            value={apiOrigin}
            onChange={e => onApiOriginChange(e.target.value)}
            placeholder="http://localhost:3000"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{mode === "login" ? "Log in" : "Register"}</CardTitle>
          <CardDescription>Username 2–64 chars; PIN exactly 4 digits.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-2 mb-4">
            <Button type="button" variant={mode === "login" ? "default" : "outline"} size="sm" onClick={() => setMode("login")}>
              Log in
            </Button>
            <Button
              type="button"
              variant={mode === "register" ? "default" : "outline"}
              size="sm"
              onClick={() => setMode("register")}
            >
              Register
            </Button>
          </div>
          <form onSubmit={e => void onSubmit(e)} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                autoComplete="username"
                value={username}
                onChange={e => setUsername(e.target.value)}
                minLength={2}
                maxLength={64}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="pin">PIN</Label>
              <Input
                id="pin"
                type="password"
                inputMode="numeric"
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                value={pin}
                onChange={e => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                maxLength={4}
                placeholder="••••"
                className="font-mono tracking-widest"
              />
            </div>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? "Please wait…" : mode === "login" ? "Log in" : "Create account"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}

export default AuthPage;
