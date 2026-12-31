"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { FormError } from "@/components/auth/form-field";
import { authClient } from "@/lib/auth-client";
import {
  TEAM_NAME_MAX_LENGTH,
  teamErrorMessage,
  validateTeamName,
} from "@/lib/teams";

const buttonClass =
  "rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium hover:bg-zinc-100 focus-visible:ring-2 focus-visible:ring-zinc-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60 dark:border-zinc-700 dark:hover:bg-zinc-900";

const dangerButtonClass =
  "rounded-md bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-800 focus-visible:ring-2 focus-visible:ring-red-500 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-60";

const inputClass =
  "rounded-md border border-zinc-300 bg-transparent px-3 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700";

/** A person who can be in a team: a member of the organization. */
export type TeamPerson = { userId: string; name: string; email: string };

export type TeamManagerTeam = {
  id: string;
  name: string;
  members: TeamPerson[];
};

type TeamManagerProps = {
  organizationId: string;
  organizationName: string;
  teams: readonly TeamManagerTeam[];
  /** Everyone in the organization; owners and admins add from this list. */
  people: readonly TeamPerson[];
  /** Owners and admins (`canManageTeams`); everyone else only reads. */
  canManage: boolean;
};

type ClientResult = Promise<{
  error: { code?: string; message?: string; status?: number } | null;
}>;

/**
 * The teams of the active organization (see `teams.ts`). Owners and admins
 * create, rename and delete teams and add or remove members; members see
 * the teams they are in, read-only. Every change goes through
 * `authClient.organization`, which Better Auth checks again on the server,
 * then the page re-renders with `router.refresh()`.
 */
export function TeamManager({
  organizationId,
  organizationName,
  teams,
  people,
  canManage,
}: TeamManagerProps) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [newName, setNewName] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(
    null,
  );
  const [confirmingDelete, setConfirmingDelete] = useState<string | null>(null);
  const [adding, setAdding] = useState<Record<string, string>>({});

  async function run(key: string, request: () => ClientResult, done: string) {
    if (pending) return false;
    setPending(key);
    setError(null);
    setStatus("");
    try {
      const { error: requestError } = await request();
      if (requestError) {
        setError(teamErrorMessage(requestError));
        return false;
      }
      setStatus(done);
      router.refresh();
      return true;
    } catch {
      setError(teamErrorMessage(null));
      return false;
    } finally {
      setPending(null);
    }
  }

  async function createTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const problem = validateTeamName(newName);
    if (problem) {
      setError(problem);
      return;
    }
    const name = newName.trim();
    const ok = await run(
      "create",
      () => authClient.organization.createTeam({ name, organizationId }),
      `Created ${name}.`,
    );
    if (ok) setNewName("");
  }

  async function renameTeam(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!renaming) return;
    const problem = validateTeamName(renaming.name);
    if (problem) {
      setError(problem);
      return;
    }
    const name = renaming.name.trim();
    const ok = await run(
      `rename:${renaming.id}`,
      () =>
        authClient.organization.updateTeam({
          teamId: renaming.id,
          data: { name, organizationId },
        }),
      `Renamed the team to ${name}.`,
    );
    if (ok) setRenaming(null);
  }

  async function deleteTeam(team: TeamManagerTeam) {
    const ok = await run(
      `delete:${team.id}`,
      () =>
        authClient.organization.removeTeam({ teamId: team.id, organizationId }),
      `Deleted ${team.name}.`,
    );
    if (ok) setConfirmingDelete(null);
  }

  async function addMember(team: TeamManagerTeam) {
    const userId = adding[team.id];
    if (!userId) return;
    const person = people.find((row) => row.userId === userId);
    const ok = await run(
      `add:${team.id}`,
      () =>
        authClient.organization.addTeamMember({
          teamId: team.id,
          userId,
          organizationId,
        }),
      `Added ${person?.name ?? "the member"} to ${team.name}.`,
    );
    if (ok) setAdding((current) => ({ ...current, [team.id]: "" }));
  }

  function removeMember(team: TeamManagerTeam, person: TeamPerson) {
    return run(
      `remove:${team.id}:${person.userId}`,
      () =>
        authClient.organization.removeTeamMember({
          teamId: team.id,
          userId: person.userId,
          organizationId,
        }),
      `Removed ${person.name} from ${team.name}.`,
    );
  }

  return (
    <section
      aria-labelledby="teams-heading"
      className="flex flex-col gap-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <div className="flex flex-col gap-1">
        <h2 id="teams-heading" className="text-lg font-semibold">
          Teams in {organizationName}
        </h2>
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {canManage
            ? "Group members into teams. Only members of this organization can be added."
            : "The teams you are in. Owners and admins manage teams."}
        </p>
      </div>
      <FormError message={error} focusOnShow />
      <p role="status" aria-live="polite" className="sr-only">
        {status}
      </p>

      {teams.length === 0 ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          {canManage
            ? "No teams yet."
            : "You are not in any team in this organization."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Teams">
          {teams.map((team) => {
            const inTeam = new Set(team.members.map((row) => row.userId));
            const candidates = people.filter((row) => !inTeam.has(row.userId));
            const isRenaming = renaming?.id === team.id;
            return (
              <li
                key={team.id}
                aria-label={team.name}
                className="flex flex-col gap-2 rounded-md border border-zinc-200 p-3 dark:border-zinc-800"
              >
                {isRenaming ? (
                  <form
                    className="flex flex-wrap items-end gap-2"
                    onSubmit={renameTeam}
                    noValidate
                  >
                    <label className="flex flex-col gap-1 text-sm font-medium">
                      New name for {team.name}
                      <input
                        className={inputClass}
                        value={renaming.name}
                        maxLength={TEAM_NAME_MAX_LENGTH + 10}
                        onChange={(event) =>
                          setRenaming({ id: team.id, name: event.target.value })
                        }
                        disabled={pending !== null}
                      />
                    </label>
                    <button
                      type="submit"
                      className={buttonClass}
                      disabled={pending !== null}
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      className={buttonClass}
                      onClick={() => setRenaming(null)}
                      disabled={pending !== null}
                    >
                      Cancel
                    </button>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-medium">{team.name}</h3>
                    {canManage ? (
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={buttonClass}
                          aria-label={`Rename ${team.name}`}
                          disabled={pending !== null}
                          onClick={() =>
                            setRenaming({ id: team.id, name: team.name })
                          }
                        >
                          Rename
                        </button>
                        {confirmingDelete === team.id ? (
                          <>
                            <button
                              type="button"
                              className={dangerButtonClass}
                              disabled={pending !== null}
                              onClick={() => void deleteTeam(team)}
                            >
                              Yes, delete {team.name}
                            </button>
                            <button
                              type="button"
                              className={buttonClass}
                              disabled={pending !== null}
                              onClick={() => setConfirmingDelete(null)}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            className={buttonClass}
                            aria-label={`Delete ${team.name}`}
                            disabled={pending !== null}
                            onClick={() => setConfirmingDelete(team.id)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    ) : null}
                  </div>
                )}

                {team.members.length === 0 ? (
                  <p className="text-sm text-zinc-600 dark:text-zinc-400">
                    No members yet.
                  </p>
                ) : (
                  <ul
                    className="flex flex-col gap-1"
                    aria-label={`Members of ${team.name}`}
                  >
                    {team.members.map((person) => (
                      <li
                        key={person.userId}
                        className="flex flex-wrap items-center justify-between gap-2 text-sm"
                      >
                        <span>
                          {person.name}{" "}
                          <span className="text-zinc-600 dark:text-zinc-400">
                            ({person.email})
                          </span>
                        </span>
                        {canManage ? (
                          <button
                            type="button"
                            className={buttonClass}
                            aria-label={`Remove ${person.name} from ${team.name}`}
                            disabled={pending !== null}
                            onClick={() => void removeMember(team, person)}
                          >
                            Remove
                          </button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                )}

                {canManage && candidates.length > 0 ? (
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="flex flex-col gap-1 text-sm font-medium">
                      Add to {team.name}
                      <select
                        className={inputClass}
                        value={adding[team.id] ?? ""}
                        onChange={(event) =>
                          setAdding((current) => ({
                            ...current,
                            [team.id]: event.target.value,
                          }))
                        }
                        disabled={pending !== null}
                      >
                        <option value="">Choose a member</option>
                        {candidates.map((person) => (
                          <option key={person.userId} value={person.userId}>
                            {person.name} ({person.email})
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      className={buttonClass}
                      disabled={pending !== null || !adding[team.id]}
                      onClick={() => void addMember(team)}
                    >
                      Add
                    </button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {canManage ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={createTeam}
          noValidate
        >
          <label className="flex flex-col gap-1 text-sm font-medium">
            New team name
            <input
              className={inputClass}
              name="teamName"
              autoComplete="off"
              value={newName}
              onChange={(event) => setNewName(event.target.value)}
              disabled={pending !== null}
            />
          </label>
          <button
            type="submit"
            className={buttonClass}
            disabled={pending !== null}
            aria-busy={pending === "create" || undefined}
          >
            {pending === "create" ? "Creating…" : "Create team"}
          </button>
        </form>
      ) : null}
    </section>
  );
}
