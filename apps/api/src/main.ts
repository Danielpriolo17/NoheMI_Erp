import 'reflect-metadata';
import 'dotenv/config';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import { AppModule } from './app.module';
import { configurarApp } from './app.setup';
import { ENTORNO, type Entorno } from './config/entorno';

async function arrancar(): Promise<void> {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    new FastifyAdapter({ trustProxy: true, bodyLimit: 1_048_576, genReqId: () => randomUUID() }),
  );
  await configurarApp(app);
  const entorno = app.get<Entorno>(ENTORNO);
  await app.listen(entorno.PUERTO, '0.0.0.0');
  console.log(`NoheMI API escuchando en http://localhost:${entorno.PUERTO}/api/v1`);
}

void arrancar();