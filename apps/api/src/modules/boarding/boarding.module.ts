import { Module } from "@nestjs/common";
import { BoardingController } from "./boarding.controller.js";
import { BoardingService } from "./boarding.service.js";

@Module({ controllers: [BoardingController], providers: [BoardingService] })
export class BoardingModule {}
