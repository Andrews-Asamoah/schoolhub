import { AcademicRolloverController } from "./academic-rollover.controller.js";
import { AcademicRolloverService } from "./academic-rollover.service.js";
import { Module } from "@nestjs/common";
import { AcademicsController } from "./academics.controller.js";
import { AcademicsService } from "./academics.service.js";
import { AcademicStructureImportService } from "./academic-structure-import.service.js";
import { PromotionRulesController } from "./promotion-rules.controller.js";
import { PromotionRulesService } from "./promotion-rules.service.js";
import { SubjectsModule } from "../subjects/subjects.module.js";

@Module({
  imports: [SubjectsModule],
  controllers: [AcademicRolloverController, AcademicsController, PromotionRulesController],
  providers: [AcademicRolloverService, AcademicsService, AcademicStructureImportService, PromotionRulesService],
  exports: [AcademicsService],
})
export class AcademicsModule {}
