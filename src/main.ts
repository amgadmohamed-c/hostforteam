import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { configureApp, parseOrigins } from './bootstrap';
import { ensureMoneyColumnsAreFloats } from './prisma/ensure-money-schema';
import { PrismaService } from './prisma/prisma.service';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Hosts that start this file directly skip `prisma migrate deploy`; make sure
  // the decimal-price columns exist before accepting requests.
  await ensureMoneyColumnsAreFloats(app.get(PrismaService));

  // CORS_ALLOW_ALL=true -> accept requests from any origin (reflects the caller's Origin header)
  const allowAllOrigins = process.env.CORS_ALLOW_ALL === 'true';

  configureApp(app, {
    trustProxy: Number(process.env.TRUST_PROXY ?? 0),
    corsOrigins: allowAllOrigins ? (true as any) : parseOrigins(process.env.CORS_ORIGINS),
  });
  app.enableShutdownHooks(); // SIGTERM: stop accepting, drain in-flight requests, then Prisma disconnects

  // The interactive docs list every internal route; do not publish them on a production host unless asked to.
  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_DOCS === 'true') {
    const doc = SwaggerModule.createDocument(app, new DocumentBuilder().setTitle('Fantasy El Regala API').setVersion('1').addBearerAuth().build());
    SwaggerModule.setup('api/docs', app, doc);
  }

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port, '0.0.0.0');
  new Logger('Bootstrap').log(`listening on :${port}`);
}
void bootstrap();