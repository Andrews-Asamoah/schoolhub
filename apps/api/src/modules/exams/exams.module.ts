import { Module } from "@nestjs/common";
import { ExamTimetableController } from "./exams.controller.js";
import { ExamTimetableService } from "./exams.service.js";

@Module({ controllers: [ExamTimetableController], providers: [ExamTimetableService] })
export class ExamTimetableModule {}
