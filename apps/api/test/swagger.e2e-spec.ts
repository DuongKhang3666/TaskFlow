import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { RequestMethod } from '@nestjs/common';
import request from 'supertest';
import { apiErrorBodySchema, ERROR_HTTP_STATUS, type ErrorCode } from '@taskflow/shared';
import { GLOBAL_PREFIX } from '../src/app.setup';
import { IS_PUBLIC_KEY } from '../src/common/decorators/public';
import { createTestApp, type TestApp } from './helpers';

interface Route {
  key: string; // "get /api/v1/boards/{boardId}"
  isPublic: boolean;
}

interface OpenApiOperation {
  summary?: string;
  security?: Array<Record<string, string[]>>;
  responses?: Record<
    string,
    {
      content?: Record<string, { schema?: unknown; examples?: Record<string, { value: unknown }> }>;
    }
  >;
}
type OpenApiDocument = { paths: Record<string, Record<string, OpenApiOperation>> };

const METHODS: Record<number, string> = {
  [RequestMethod.GET]: 'get',
  [RequestMethod.POST]: 'post',
  [RequestMethod.PUT]: 'put',
  [RequestMethod.DELETE]: 'delete',
  [RequestMethod.PATCH]: 'patch',
};

function joinPath(...parts: string[]): string {
  return `/${parts
    .map((p) => p.replace(/^\/+|\/+$/g, ''))
    .filter(Boolean)
    .join('/')}`;
}

/** Every route registered in the app, read from the Nest metadata (not from the OpenAPI doc). */
function listRoutes(t: TestApp): Route[] {
  const routes: Route[] = [];
  const modules = t.app.get(ModulesContainer, { strict: false });
  for (const module of modules.values()) {
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype;
      if (!controller) continue;
      const base = Reflect.getMetadata(PATH_METADATA, controller) as string | string[];
      const prototype = controller.prototype as Record<string, unknown>;
      for (const name of Object.getOwnPropertyNames(prototype)) {
        const handler = prototype[name];
        if (typeof handler !== 'function') continue;
        const method = Reflect.getMetadata(METHOD_METADATA, handler) as number | undefined;
        if (method === undefined) continue;
        const path = Reflect.getMetadata(PATH_METADATA, handler) as string;
        const isPublic =
          Reflect.getMetadata(IS_PUBLIC_KEY, handler) === true ||
          Reflect.getMetadata(IS_PUBLIC_KEY, controller) === true;
        const full = joinPath(
          GLOBAL_PREFIX,
          (Array.isArray(base) ? base[0] : base) ?? '',
          path,
        ).replace(/:(\w+)/g, '{$1}');
        routes.push({ key: `${METHODS[method]} ${full}`, isPublic });
      }
    }
  }
  return routes;
}

/**
 * WP 3.1 guard: every route of the app (including future ones) must be documented in OpenAPI with
 * a summary, success + error responses, and `bearerAuth` unless it is `@Public()`.
 */
describe('OpenAPI document', () => {
  let t: TestApp;
  let doc: OpenApiDocument;
  let routes: Route[];

  beforeAll(async () => {
    t = await createTestApp({ env: { SWAGGER_ENABLED: 'true' } });
    const res = await request(t.server).get('/api/docs-json').expect(200);
    doc = res.body as OpenApiDocument;
    routes = listRoutes(t);
  });
  afterAll(() => t.close());

  function operationOf(route: Route): OpenApiOperation | undefined {
    const [method = '', path = ''] = route.key.split(' ');
    return doc.paths[path]?.[method];
  }

  it('discovers the routes of the app', () => {
    expect(routes.length).toBeGreaterThan(50);
  });

  it('documents exactly the routes that exist (no missing, no orphan operations)', () => {
    const documented = Object.entries(doc.paths).flatMap(([path, ops]) =>
      Object.keys(ops).map((method) => `${method} ${path}`),
    );
    expect(documented.sort()).toEqual(routes.map((r) => r.key).sort());
  });

  it('gives every route a summary', () => {
    const missing = routes.filter((r) => !operationOf(r)?.summary?.trim()).map((r) => r.key);
    expect(missing).toEqual([]);
  });

  it('declares bearerAuth on every route that is not @Public(), and only on those', () => {
    const wrong = routes
      .filter((r) => {
        const secured = operationOf(r)?.security?.some((s) => 'bearer' in s) ?? false;
        return secured === r.isPublic;
      })
      .map((r) => `${r.key} (public=${String(r.isPublic)})`);
    expect(wrong).toEqual([]);
  });

  it('documents a success (2xx/302) response, and a 401 on every secured route', () => {
    const problems: string[] = [];
    for (const route of routes) {
      const statuses = Object.keys(operationOf(route)?.responses ?? {});
      if (!statuses.some((s) => /^(2\d\d|302)$/.test(s))) problems.push(`${route.key}: no success`);
      if (!route.isPublic && !statuses.includes('401')) problems.push(`${route.key}: no 401`);
    }
    expect(problems).toEqual([]);
  });

  it('describes every JSON success body with a schema', () => {
    const missing = routes
      .filter((r) => {
        const responses = operationOf(r)?.responses ?? {};
        return Object.entries(responses)
          .filter(([status]) => /^2\d\d$/.test(status) && status !== '204')
          .some(([, response]) => !response.content?.['application/json']?.schema);
      })
      .map((r) => r.key);
    // Multipart upload response is JSON too; nothing is exempt.
    expect(missing).toEqual([]);
  });

  it('every documented error example uses the { error } envelope and matches its HTTP status', () => {
    const problems: string[] = [];
    for (const route of routes) {
      const responses = operationOf(route)?.responses ?? {};
      for (const [status, response] of Object.entries(responses)) {
        if (!/^[45]\d\d$/.test(status)) continue;
        // The health probe answers 503 with its own { status, db } body (spec 8.1), not the envelope.
        if (route.key === `get /${GLOBAL_PREFIX}/health` && status === '503') continue;
        const examples = response.content?.['application/json']?.examples;
        if (!examples || Object.keys(examples).length === 0) {
          problems.push(`${route.key} ${status}: no error example`);
          continue;
        }
        for (const [name, example] of Object.entries(examples)) {
          const parsed = apiErrorBodySchema.safeParse(example.value);
          if (!parsed.success) {
            problems.push(`${route.key} ${status} ${name}: invalid envelope`);
          } else if (ERROR_HTTP_STATUS[parsed.data.error.code as ErrorCode] !== Number(status)) {
            problems.push(`${route.key} ${status} ${name}: code/status mismatch`);
          }
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it('documents the checklist routes of v1.1 with their bodies and errors', () => {
    const path = (suffix: string) => `/${GLOBAL_PREFIX}${suffix}`;
    const operations = [
      doc.paths[path('/cards/{cardId}/checklist')]?.post,
      doc.paths[path('/checklist-items/{itemId}')]?.patch,
      doc.paths[path('/checklist-items/{itemId}/move')]?.post,
    ] as ((OpenApiOperation & { requestBody?: unknown }) | undefined)[];
    for (const operation of operations) {
      expect(operation?.requestBody).toBeDefined();
    }
    expect(doc.paths[path('/checklist-items/{itemId}')]?.delete?.responses).toHaveProperty('204');
    expect(operations[0]?.responses?.['409']?.content?.['application/json']?.examples).toEqual(
      expect.objectContaining({ CHECKLIST_FULL: expect.anything() }),
    );
  });

  it('documents request bodies of mutating routes that take one', () => {
    const post = doc.paths[`/${GLOBAL_PREFIX}/lists/{listId}/cards`]?.post as
      | (OpenApiOperation & { requestBody?: { content: Record<string, { schema: unknown }> } })
      | undefined;
    expect(post?.requestBody?.content['application/json']?.schema).toBeDefined();
  });
});
