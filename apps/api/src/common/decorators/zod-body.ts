import { Body, Param, Query } from '@nestjs/common';
import { ApiBody, ApiParam, ApiQuery } from '@nestjs/swagger';
import { z } from 'zod';
import { ZodValidationPipe } from '../pipes/zod-validation.pipe';

type JsonSchema = Record<string, unknown> & {
  properties?: Record<string, Record<string, unknown>>;
  required?: string[];
};

/** JSON Schema of the request side of a zod schema (zod 4 `z.toJSONSchema`, spec 10.5). */
export function toRequestJsonSchema(schema: z.ZodType): JsonSchema {
  const json = z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }) as JsonSchema;
  delete json.$schema;
  return json;
}

function methodDescriptor(target: object, key: string | symbol | undefined): PropertyDescriptor {
  if (key === undefined) {
    throw new Error('Zod decorators can only be used on controller method parameters');
  }
  const descriptor = Object.getOwnPropertyDescriptor(target, key);
  if (!descriptor) {
    throw new Error(`Cannot find method ${String(key)}`);
  }
  return descriptor;
}

/** `@ZodBody(createCardSchema) input: CreateCardInput` - validates the body and documents it. */
export function ZodBody(schema: z.ZodType): ParameterDecorator {
  return (target, key, index) => {
    Body(new ZodValidationPipe(schema))(target, key, index);
    ApiBody({ schema: toRequestJsonSchema(schema) })(
      target,
      key as string,
      methodDescriptor(target, key),
    );
  };
}

/** `@ZodQuery(paginationQuerySchema) query: PaginationQuery` - validates the query string. */
export function ZodQuery(schema: z.ZodType): ParameterDecorator {
  return (target, key, index) => {
    Query(new ZodValidationPipe(schema))(target, key, index);
    const json = toRequestJsonSchema(schema);
    const required = new Set(json.required ?? []);
    for (const [name, property] of Object.entries(json.properties ?? {})) {
      ApiQuery({ name, required: required.has(name), schema: property })(
        target,
        key as string,
        methodDescriptor(target, key),
      );
    }
  };
}

/** `@ZodParam(cardIdParamSchema) { cardId }: CardIdParam` - validates all route params. */
export function ZodParam(schema: z.ZodType): ParameterDecorator {
  return (target, key, index) => {
    Param(new ZodValidationPipe(schema))(target, key, index);
    const json = toRequestJsonSchema(schema);
    for (const [name, property] of Object.entries(json.properties ?? {})) {
      ApiParam({ name, required: true, schema: property })(
        target,
        key as string,
        methodDescriptor(target, key),
      );
    }
  };
}
