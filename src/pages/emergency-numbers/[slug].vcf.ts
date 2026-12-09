// Static vCard per contact (/emergency-numbers/<group>-<n>.vcf) for the "Simpan" button:
// iOS Safari opens it as a contact preview, Android downloads it and opens Contacts.
import type { APIRoute, GetStaticPaths } from "astro";
import { EMERGENCY_NUMBERS, vcard, vcardSlug } from "../../data/emergency-numbers";

export const prerender = true;

export const getStaticPaths = (() =>
  EMERGENCY_NUMBERS.flatMap((g) =>
    g.contacts.flatMap((c, i) =>
      c.number ? [{ params: { slug: vcardSlug(g, i) }, props: { body: vcard(g, c) } }] : [],
    ),
  )) satisfies GetStaticPaths;

export const GET: APIRoute = ({ props }) =>
  new Response(props.body as string, { headers: { "Content-Type": "text/vcard; charset=utf-8" } });
