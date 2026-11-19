"use client";

import { Loader2, ShieldAlert, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";

import { ActionButton } from "@/components/action-button";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { PageHeader } from "@/components/shell/page-header";
import { matchesQuery, useShell } from "@/components/shell/shell-context";
import { EmptyState, ErrorAlert, TableSkeleton } from "@/components/states";
import { StatusChip } from "@/components/status";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { runAction } from "@/lib/actions";
import { useAuth } from "@/lib/auth";
import { formatDateTime, formatRelative } from "@/lib/format";
import type { Role, User } from "@/lib/types";
import { useResource } from "@/lib/use-resource";

const MIN_PASSWORD = 12;

function CreateUserDialog({ onCreated }: { onCreated: () => void }) {
  const { api } = useAuth();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function reset() {
    setEmail("");
    setPassword("");
    setRole("editor");
    setError(null);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_PASSWORD) {
      setError(`The password needs at least ${MIN_PASSWORD} characters.`);
      return;
    }
    setBusy(true);
    const ok = await runAction(() => api.createUser({ email: email.trim(), password, role }), {
      success: `Created ${email.trim()}.`,
    });
    setBusy(false);
    if (ok) {
      setOpen(false);
      reset();
      onCreated();
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (busy) return;
        setOpen(o);
        if (!o) reset();
      }}
    >
      <DialogTrigger asChild>
        <ActionButton data-testid="create-user-button">
          <UserPlus className="size-4" aria-hidden />
          Add user
        </ActionButton>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>Add a user</DialogTitle>
            <DialogDescription>
              Editors manage sources and see conversations and leads. Admins can also manage users.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor="new-user-email">Email</Label>
            <Input
              id="new-user-email"
              type="email"
              autoComplete="off"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="new-user-password">Initial password</Label>
            <Input
              id="new-user-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p className="text-muted-foreground text-xs">
              At least {MIN_PASSWORD} characters. Share it securely; it is stored only as an Argon2
              hash.
            </p>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="new-user-role">Role</Label>
            <Select value={role} onValueChange={(v) => setRole(v as Role)}>
              <SelectTrigger id="new-user-role" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="editor">Editor</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {error && (
            <p role="alert" className="text-destructive text-sm">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy}>
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Create user
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function UsersTable() {
  const { api, me, readOnly } = useAuth();
  const { query } = useShell();
  const { data, error, loading, reload } = useResource("users", (signal) => api.users(signal));
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toToggle, setToToggle] = useState<User | null>(null);

  async function changeRole(user: User, role: Role) {
    if (role === user.role) return;
    setBusyId(user.id);
    await runAction(() => api.updateUser(user.id, { role }), {
      success: `${user.email} is now ${role}.`,
    });
    setBusyId(null);
    await reload();
  }

  return (
    <>
      <PageHeader
        eyebrow="Access control"
        title="Users"
        description="People who can sign in to this admin console."
        actions={<CreateUserDialog onCreated={() => void reload()} />}
      />
      {error && <ErrorAlert message={error} onRetry={() => void reload()} />}
      <Card className="shadow-card gap-0 overflow-hidden rounded-xl py-0">
        {!data && loading ? (
          <TableSkeleton rows={3} />
        ) : data && data.length === 0 ? (
          <EmptyState title="No users" />
        ) : data ? (
          <Table data-testid="users-table">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Last sign-in</TableHead>
                <TableHead>Created</TableHead>
                <TableHead className="pr-4 text-right">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data
                .filter((u) => matchesQuery(query, u.email, u.role))
                .map((u) => {
                  const self = u.id === me.user.id;
                  return (
                    <TableRow key={u.id} data-testid="user-row">
                      <TableCell className="max-w-64 truncate pl-4 font-medium">
                        {u.email}
                        {self && (
                          <span className="text-muted-foreground ml-2 text-xs font-normal">
                            (you)
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <Select
                          value={u.role}
                          onValueChange={(v) => void changeRole(u, v as Role)}
                          disabled={self || readOnly || busyId === u.id}
                        >
                          <SelectTrigger
                            size="sm"
                            className="w-28"
                            aria-label={`Role of ${u.email}`}
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="editor">Editor</SelectItem>
                            <SelectItem value="admin">Admin</SelectItem>
                          </SelectContent>
                        </Select>
                      </TableCell>
                      <TableCell>
                        {u.is_active ? (
                          <StatusChip tone="success">Active</StatusChip>
                        ) : (
                          <StatusChip tone="neutral">Deactivated</StatusChip>
                        )}
                      </TableCell>
                      <TableCell
                        className="whitespace-nowrap"
                        title={formatDateTime(u.last_login_at)}
                      >
                        {formatRelative(u.last_login_at)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap">
                        {formatDateTime(u.created_at)}
                      </TableCell>
                      <TableCell className="pr-4 text-right">
                        {!self && (
                          <ActionButton
                            variant={u.is_active ? "ghost" : "outline"}
                            size="sm"
                            className={
                              u.is_active ? "text-destructive hover:text-destructive" : undefined
                            }
                            onClick={() => setToToggle(u)}
                            disabled={busyId === u.id}
                          >
                            {u.is_active ? "Deactivate" : "Reactivate"}
                          </ActionButton>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
            </TableBody>
          </Table>
        ) : null}
      </Card>

      <ConfirmDialog
        open={toToggle !== null}
        onOpenChange={(o) => !o && setToToggle(null)}
        title={toToggle?.is_active ? "Deactivate this user?" : "Reactivate this user?"}
        destructive={!!toToggle?.is_active}
        confirmLabel={toToggle?.is_active ? "Deactivate" : "Reactivate"}
        description={
          toToggle?.is_active ? (
            <p>
              <strong className="text-foreground">{toToggle.email}</strong> is signed out everywhere
              and can&apos;t sign in until reactivated.
            </p>
          ) : (
            <p>
              <strong className="text-foreground">{toToggle?.email}</strong> will be able to sign in
              again.
            </p>
          )
        }
        onConfirm={async () => {
          if (!toToggle) return;
          const target = toToggle;
          const ok = await runAction(
            () => api.updateUser(target.id, { is_active: !target.is_active }),
            {
              success: target.is_active ? "User deactivated." : "User reactivated.",
            },
          );
          if (ok) await reload();
          return ok;
        }}
      />
    </>
  );
}

export default function UsersPage() {
  const { isAdmin } = useAuth();
  if (!isAdmin) {
    return (
      <Alert className="max-w-xl">
        <ShieldAlert className="size-4" aria-hidden />
        <AlertTitle>Admins only</AlertTitle>
        <AlertDescription>
          Your role (editor) can&apos;t manage users. Ask an admin for help.
        </AlertDescription>
      </Alert>
    );
  }
  return <UsersTable />;
}
