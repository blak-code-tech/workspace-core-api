import { Logger, ValidationPipe, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { readHttpConfig } from './config/runtime-config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { abortOnError: false });
  try {
    const { port, origins, swagger } = readHttpConfig(process.env);
    if (origins.length) {
      app.enableCors({ origin: origins });
    }
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    app.enableVersioning({ type: VersioningType.URI });
    app.enableShutdownHooks();

    if (swagger) {
      const config = new DocumentBuilder()
        .addBearerAuth()
        .setTitle('Workspace Core API')
        .setDescription('Teams, projects, documents, and workspace access.')
        .setVersion('1.0')
        .build();
      SwaggerModule.setup('api', app, () =>
        SwaggerModule.createDocument(app, config),
      );
    }

    await app.listen(port, '0.0.0.0');
  } catch (error) {
    await app.close();
    throw error;
  }
}

void bootstrap().catch((error: unknown) => {
  Logger.error(
    error instanceof Error ? error.message : 'Startup failed',
    'Bootstrap',
  );
  process.exitCode = 1;
});
