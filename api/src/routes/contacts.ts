import { and, asc, eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { requireAuth } from "../auth/plugin.js";
import { db } from "../db/index.js";
import { contacts, guests } from "../db/schema.js";
import { loadOwnedEvent } from "../lib/ownership.js";
import { printVisible } from "../lib/print/access.js";
import {
  contactInputSchema,
  contactsFromGuests,
  contactView,
  MAX_CONTACTS,
  MAX_CONTACTS_PER_ADD,
  normalizeContact,
  prepareContacts,
  type ContactInput,
} from "../lib/print/contacts.js";

// Holiday cards: the host's personal address book (migration 0027). Behind the
// print flags like every print route: PRINT_US off for the caller = 404.
// Owner only, always: a contact is returned to the host who saved it and to
// nobody else (no public route, no co-host access).

async function existingKeys(hostId: string) {
  return db.select({ name: contacts.name, postalCode: contacts.postalCode }).from(contacts).where(eq(contacts.hostId, hostId));
}

/** Inserts a validated batch; rows that hit the unique index in a race count as duplicates. */
async function addContacts(hostId: string, inputs: readonly ContactInput[]) {
  const existing = await existingKeys(hostId);
  const { rows, skipped } = prepareContacts(inputs, existing);
  const room = Math.max(0, MAX_CONTACTS - existing.length);
  const take = rows.slice(0, room);
  const inserted = take.length
    ? await db
        .insert(contacts)
        .values(take.map((r) => ({ hostId, ...r })))
        .onConflictDoNothing()
        .returning()
    : [];
  return {
    added: inserted.length,
    skipped: skipped.length + (take.length - inserted.length),
    overLimit: rows.length - take.length,
    problems: skipped,
    contacts: inserted.map(contactView),
  };
}

export async function addressBookRoutes(app: FastifyInstance) {
  app.register(async (host) => {
    host.addHook("onRequest", requireAuth);
    host.addHook("onRequest", async (req, reply) => {
      if (!req.userId) return;
      if (!(await printVisible(req.userId))) return reply.code(404).send({ error: "not_found" });
    });

    host.get("/me/contacts", async (req) => {
      const rows = await db.select().from(contacts).where(eq(contacts.hostId, req.userId!)).orderBy(asc(contacts.name));
      return { contacts: rows.map(contactView), max: MAX_CONTACTS };
    });

    // One or many (the web's CSV import sends up to 500 at a time). Bad rows
    // and duplicates are skipped and reported by index; the rest are added.
    host.post(
      "/me/contacts",
      { schema: { body: z.object({ contacts: z.array(contactInputSchema).min(1).max(MAX_CONTACTS_PER_ADD) }) } },
      async (req, reply) => {
        const { contacts: inputs } = req.body as { contacts: ContactInput[] };
        const r = await addContacts(req.userId!, inputs);
        // A single add that failed says why, like the guest routes.
        if (inputs.length === 1 && r.added === 0) {
          const p = r.problems[0];
          if (p) return reply.code(p.reason === "duplicate" ? 409 : 400).send({ error: p.reason });
          return reply.code(409).send({ error: r.overLimit ? "contact_limit" : "duplicate" });
        }
        return r;
      },
    );

    // Copy guests with a complete US address from one of the host's events.
    host.post(
      "/me/contacts/from-event",
      { schema: { body: z.object({ eventId: z.string().uuid() }) } },
      async (req, reply) => {
        const { eventId } = req.body as { eventId: string };
        if (!(await loadOwnedEvent(eventId, req.userId!, reply))) return;
        const rows = await db
          .select({
            name: guests.name,
            email: guests.email,
            addressLine1: guests.addressLine1,
            addressLine2: guests.addressLine2,
            city: guests.city,
            region: guests.region,
            postalCode: guests.postalCode,
            country: guests.country,
          })
          .from(guests)
          .where(eq(guests.eventId, eventId));
        const inputs = contactsFromGuests(rows);
        const r = inputs.length ? await addContacts(req.userId!, inputs) : { added: 0, skipped: 0, overLimit: 0, problems: [], contacts: [] };
        return { ...r, guests: rows.length, withAddress: inputs.length };
      },
    );

    const params = z.object({ contactId: z.string().uuid() });

    // Replaces the contact's fields (name, email, address). An address change
    // clears its verification. Same name + ZIP as another contact = 409.
    host.patch("/me/contacts/:contactId", { schema: { params, body: contactInputSchema } }, async (req, reply) => {
      const { contactId } = req.params as { contactId: string };
      const r = normalizeContact(req.body as ContactInput);
      if (!r.ok) return reply.code(400).send({ error: r.error });
      const [cur] = await db
        .select()
        .from(contacts)
        .where(and(eq(contacts.id, contactId), eq(contacts.hostId, req.userId!)))
        .limit(1);
      if (!cur) return reply.code(404).send({ error: "not_found" });
      const sameAddress =
        cur.addressLine1 === r.value.addressLine1 &&
        cur.addressLine2 === r.value.addressLine2 &&
        cur.city === r.value.city &&
        cur.region === r.value.region &&
        cur.postalCode === r.value.postalCode;
      const values = sameAddress
        ? { ...r.value, addressVerifiedAt: cur.addressVerifiedAt, addressDeliverable: cur.addressDeliverable }
        : r.value;
      const [row] = await db
        .update(contacts)
        .set({ ...values, updatedAt: new Date() })
        .where(and(eq(contacts.id, contactId), eq(contacts.hostId, req.userId!)))
        .returning();
      if (!row) return reply.code(404).send({ error: "not_found" });
      return contactView(row);
    });

    host.delete("/me/contacts/:contactId", { schema: { params } }, async (req, reply) => {
      const { contactId } = req.params as { contactId: string };
      const gone = await db
        .delete(contacts)
        .where(and(eq(contacts.id, contactId), eq(contacts.hostId, req.userId!)))
        .returning({ id: contacts.id });
      if (!gone.length) return reply.code(404).send({ error: "not_found" });
      return reply.code(204).send();
    });
  });
}
