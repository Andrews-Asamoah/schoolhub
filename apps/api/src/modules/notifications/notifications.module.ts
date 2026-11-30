import { SchoolSmsModule } from "./school-sms.module.js";
import { NotificationDeliveryAdminGuard, NotificationDeliveryController, ResendWebhookController } from "./delivery.controller.js";
import { NotificationDeliveryService, NotificationTransport } from "./delivery.service.js";
import { Module } from "@nestjs/common";
import { PrismaModule } from "../../prisma/prisma.module.js";
import { RolesGuard } from "../../common/guards/roles.guard.js";
import { SchoolTenantGuard } from "../../common/guards/school-tenant.guard.js";
import { SuperAdminGuard } from "../../common/guards/super-admin.guard.js";
import { NotificationsController, PlatformNotificationsController } from "./notifications.controller.js";
import { MobilePushService } from "./mobile-push.service.js";
import { NotificationsService } from "./notifications.service.js";

@Module({
  imports: [PrismaModule, SchoolSmsModule],
  controllers: [NotificationDeliveryController, ResendWebhookController, NotificationsController, PlatformNotificationsController],
  providers: [NotificationDeliveryAdminGuard, NotificationDeliveryService, NotificationTransport, NotificationsService, MobilePushService, SchoolTenantGuard, RolesGuard, SuperAdminGuard],
})
export class NotificationsModule {}
