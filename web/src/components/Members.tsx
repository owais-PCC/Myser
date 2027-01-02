import { useQueryClient } from '@tanstack/react-query';
import { Copy, Plus, Share2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { api, type Invite, type Member } from '@/api/client';
import { useBooks, useInvites, useMembers, useWrite } from '@/api/queries';
import { showDate } from '@/lib/dates';
import { choiceOf, fromChoice, ROLES, type Choice } from '@/lib/roles';
import { Button } from './ui/button';
import { Confirm, Dialog } from './ui/dialog';
import { FormError, Input } from './ui/form';
import { Card, LoadError, Skeleton } from './ui/misc';
import { Select } from './ui/select';

type InviteChoice = Invite['role'] | 'own';
type Opened = { invite: { again?: Invite } } | { change: Member } | { remove: Member } | { revoke: Invite };

/** Who can open these books. Everyone sees the list; owners and admins manage it. */
export function Members() {
  const { me, entity, canManage } = useBooks();
  const members = useMembers(entity.id);
  // Without a plan nobody can be added, but people can still be removed, and the books handed to someone who has a plan.
  const manages = entity.role === 'owner' || entity.role === 'admin';
  const invites = useInvites(entity.id, manages);
  const [open, setOpen] = useState<Opened>();
  const close = () => setOpen(undefined);
  const row = 'flex flex-wrap items-center gap-x-3 gap-y-2 px-5 py-3';
  const buttons = 'flex justify-end gap-2 empty:hidden max-sm:w-full';

  return (
    <Card className="text-sm">
      <div className="flex min-h-14 items-center justify-between gap-3 px-5 pt-3">
        <h2 className="font-semibold">Members</h2>
        {canManage && <Button variant="outline" size="sm" onClick={() => setOpen({ invite: {} })}><Plus /> Invite</Button>}
      </div>
      {!members.data ? (members.error ? <LoadError error={members.error} retry={() => void members.refetch()} /> : <div className="p-5"><Skeleton className="h-12" /></div>) : (
        <ul className="divide-y">
          {members.data.map((m) => {
            const self = m.user_id === me.id;
            // Only an owner may change an owner.
            const manageable = manages && (m.role !== 'owner' || entity.role === 'owner');
            return (
              <li key={m.user_id} className={row}>
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate font-medium">{m.name}{self && ' (you)'}</p>
                  <p className="truncate text-muted-foreground">{m.email}</p>
                </div>
                <span className="text-muted-foreground">{ROLES[choiceOf(m)].label}</span>
                <div className={buttons}>
                  {manageable && <Button variant="outline" size="sm" aria-label={`Change what ${m.name} can do`} onClick={() => setOpen({ change: m })}>Change</Button>}
                  {(self ? members.data.length > 1 : manageable) && (
                    <Button variant="ghost" size="sm" aria-label={self ? 'Leave these books' : `Remove ${m.name}`} onClick={() => setOpen({ remove: m })}>{self ? 'Leave' : 'Remove'}</Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {manages && invites.error && !invites.data && <LoadError error={invites.error} retry={() => void invites.refetch()} />}
      {manages && invites.data && invites.data.length > 0 && (
        <div className="border-t pt-4">
          <h3 className="px-5 font-semibold">Invited, not joined yet</h3>
          <ul className="divide-y">
            {invites.data.map((i) => (
              <li key={i.id} className={row}>
                <div className="min-w-0 flex-1 basis-40">
                  <p className="truncate font-medium">{i.email}</p>
                  <p className="text-muted-foreground">{ROLES[choiceOf(i)].label} · Link works until {expiry(i.expires_at)}</p>
                </div>
                <div className={buttons}>
                  {canManage && <Button variant="outline" size="sm" aria-label={`New link for ${i.email}`} onClick={() => setOpen({ invite: { again: i } })}>New link</Button>}
                  <Button variant="ghost" size="sm" aria-label={`Cancel the invite for ${i.email}`} onClick={() => setOpen({ revoke: i })}>Cancel</Button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
      {open && 'invite' in open && <InviteDialog {...open.invite} onClose={close} />}
      {open && 'change' in open && <RoleDialog member={open.change} onClose={close} />}
      {open && 'remove' in open && <RemoveDialog member={open.remove} onClose={close} />}
      {open && 'revoke' in open && <RevokeDialog invite={open.revoke} onClose={close} />}
    </Card>
  );
}

/** The day an invite ends, where the user is. */
const expiry = (at: string) => showDate(new Intl.DateTimeFormat('en-CA').format(new Date(at)));

function RoleSelect<R extends Choice>({ who = 'They', value, roles, onChange }: { who?: string; value: R; roles: readonly R[]; onChange: (role: R) => void }) {
  return (
    <Select label={`What ${who.toLowerCase()} can do`} value={value} onChange={(v) => onChange(v as R)} hint={`${who} can ${ROLES[value].can}`}>
      {roles.map((r) => <option key={r} value={r}>{ROLES[r].label}</option>)}
    </Select>
  );
}

/** Adds another person. They get an email, or the link is sent by hand. */
export function InviteDialog({ again, choice = 'bookkeeper', onClose }: { /** Someone who needs a new link. */ again?: Invite; choice?: InviteChoice; onClose: () => void }) {
  const oldEmail = again?.email ?? '';
  const { entity } = useBooks();
  const [email, setEmail] = useState(oldEmail);
  const [role, setRole] = useState(again ? choiceOf(again) as InviteChoice : choice);
  const [checked, setChecked] = useState(false);
  const create = useWrite(entity.id, () => api.createInvite(entity.id, { email: email.trim(), ...fromChoice(role) }));
  const bad = !/^\S+@\S+\.\S+$/.test(email.trim());
  const made = create.data;

  if (made) {
    const share = { title: `Join ${entity.name} on Myserly`, text: `Join “${entity.name}” on Myserly, and we keep track of our money together:`, url: made.url };
    return (
      <Dialog title={made.emailed ? 'Invitation sent' : 'Send this link'} onClose={onClose} className="sm:max-w-md">
        <div className="grid gap-4 text-sm">
          {made.emailed ? <p>We emailed <strong className="wrap-anywhere">{made.invite.email}</strong>. If nothing arrives, they should look in their spam folder, or you can send them this link yourself.</p>
            : <p>Send it to <strong className="wrap-anywhere">{made.invite.email}</strong> yourself, for example on WhatsApp.</p>}
          <Input label="Invite link" value={made.url} readOnly onFocus={(e) => e.target.select()}
            hint={`Works once, until ${expiry(made.invite.expires_at)}, and only when they sign in with that address. You won’t see it again, but you can make a new one.`} />
          <div className="flex flex-wrap justify-end gap-2">
            {'share' in navigator && <Button variant="outline" onClick={() => void navigator.share(share).catch(() => undefined)}><Share2 /> Share</Button>}
            <Button onClick={() => navigator.clipboard.writeText(made.url).then(() => toast.success('Link copied'), () => toast.error('Copying isn’t allowed here. Select the link and copy it.'))}><Copy /> Copy link</Button>
          </div>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog title={oldEmail ? 'New invite link' : 'Invite someone'} onClose={onClose} className="sm:max-w-md">
      <form noValidate className="grid gap-4" onSubmit={(e) => { e.preventDefault(); setChecked(true); if (!bad) create.mutate(undefined); }}>
        <Input label="Email" type="email" value={email} maxLength={254} autoComplete="off" autoFocus={!oldEmail} readOnly={oldEmail !== ''} onChange={(e) => setEmail(e.target.value)}
          error={checked && bad ? 'Enter an email address' : null} hint={oldEmail ? 'The earlier link will stop working.' : 'Use the address of the Google account they sign in with. Next, you get a link to send them.'} />
        <RoleSelect value={role} roles={['admin', 'bookkeeper', 'own', 'viewer']} onChange={setRole} />
        <FormError error={create.error} />
        <Button type="submit" busy={create.isPending} className="justify-self-end">{oldEmail ? 'Make a new link' : 'Invite'}</Button>
      </form>
    </Dialog>
  );
}

function RoleDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const { me, entity } = useBooks();
  const client = useQueryClient();
  const before = choiceOf(member);
  const [role, setRole] = useState<Choice>(before);
  const self = member.user_id === me.id;
  const save = useWrite(entity.id, () => api.updateMember(entity.id, member.user_id, fromChoice(role)), () => {
    // My own role decides what I'm shown.
    if (self) void client.invalidateQueries({ queryKey: ['me'] });
    toast.success('Saved');
    onClose();
  });
  return (
    <Dialog title={self ? 'What you can do' : `What ${member.name} can do`} onClose={onClose} className="sm:max-w-md">
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (role === before) onClose(); else save.mutate(undefined); }}>
        <RoleSelect who={self ? 'You' : 'They'} value={role} roles={entity.role === 'owner' ? ['owner', 'admin', 'bookkeeper', 'own', 'viewer'] : ['admin', 'bookkeeper', 'own', 'viewer']} onChange={setRole} />
        {self && role !== before && <p className="text-sm text-muted-foreground">You can’t undo this yourself. Someone else would have to change it back.</p>}
        {role === 'owner' && !self && before !== 'owner' && <p className="text-sm text-muted-foreground">They will also be able to remove you.</p>}
        <FormError error={save.error} />
        <Button type="submit" busy={save.isPending} className="justify-self-end">Save</Button>
      </form>
    </Dialog>
  );
}

function RemoveDialog({ member, onClose }: { member: Member; onClose: () => void }) {
  const { me, entity } = useBooks();
  const client = useQueryClient();
  const navigate = useNavigate();
  const self = member.user_id === me.id;
  const remove = useWrite(entity.id, () => api.removeMember(entity.id, member.user_id), async () => {
    toast.success(self ? `You left ${entity.name}` : `${member.name} was removed`);
    if (!self) return onClose();
    await client.invalidateQueries({ queryKey: ['me'] });
    navigate('/open', { replace: true });
  });
  return (
    <Confirm title={self ? `Leave ${entity.name}?` : `Remove ${member.name}?`} action={self ? 'Leave' : 'Remove'} busy={remove.isPending} error={remove.error}
      onConfirm={() => remove.mutate(undefined)} onClose={onClose}>
      {self ? 'You will no longer be able to open these books. To come back, someone has to invite you again.' : 'They will no longer be able to open these books.'} Everything {self ? 'you' : 'they'} added stays.
    </Confirm>
  );
}

function RevokeDialog({ invite, onClose }: { invite: Invite; onClose: () => void }) {
  const { entity } = useBooks();
  const revoke = useWrite(entity.id, () => api.revokeInvite(entity.id, invite.id), () => { toast.success('Invite cancelled'); onClose(); });
  return (
    <Confirm title="Cancel this invite?" action="Cancel invite" dismiss="Keep it" busy={revoke.isPending} error={revoke.error} onConfirm={() => revoke.mutate(undefined)} onClose={onClose}>
      The link for <span className="wrap-anywhere">{invite.email}</span> will stop working.
    </Confirm>
  );
}
