import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import Shell from '../../components/Shell';
import { resolveInstalled } from '../../components/nav';
import { requireSession } from '../../lib/session';

export default async function TenantLayout({
  children, params,
}: {
  children: ReactNode;
  params: Promise<{ tenant: string }>;
}) {
  const { tenant: slug } = await params;
  const session = await requireSession(slug);
  if (!session) redirect('/sign-in');
  const { store, tenant, user, ctx } = session;

  const modules = resolveInstalled(tenant, store.all('moduleInstalls', tenant.id));
  const mine = store.all('notifications', tenant.id)
    .filter((n: any) => !n.userId || n.userId === user.id)
    .sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const notifications = mine.slice(0, 20).map((n: any) => ({
    id: String(n.id),
    title: n.title ?? n.message ?? n.payload?.title ?? n.payload?.message ?? 'Notification',
    body: n.body ?? n.detail ?? n.payload?.body,
    href: n.href ?? n.link ?? n.payload?.href,
    read: !!(n.read ?? n.readAt ?? n.isRead),
    createdAt: n.createdAt,
  }));
  const notificationsUnread = mine.filter((n: any) => !(n.read ?? n.readAt ?? n.isRead)).length;

  return (
    <Shell
      tenant={{ slug: tenant.slug, name: tenant.name, currency: tenant.currency, city: tenant.city ?? tenant.settings?.city }}
      user={{ name: user.name, email: user.email, roleKey: ctx.roleKey }}
      modules={modules}
      permissions={ctx.permissions}
      notifications={notifications}
      notificationsUnread={notificationsUnread}
    >
      {children}
    </Shell>
  );
}
