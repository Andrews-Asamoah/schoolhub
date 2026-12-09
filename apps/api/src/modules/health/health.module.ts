import { Module } from "@nestjs/common";
import { PupilHealthController } from "./health.controller.js";
import { HealthService } from "./health.service.js";

@Module({ controllers: [PupilHealthController], providers: [HealthService] })
export class HealthModule {}
