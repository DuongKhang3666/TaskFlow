import { Module } from '@nestjs/common';
import { CardLinksController } from './card-links.controller';
import { CardLinksService } from './card-links.service';
import { CardsController } from './cards.controller';
import { CardsService } from './cards.service';

@Module({
  controllers: [CardsController, CardLinksController],
  providers: [CardsService, CardLinksService],
})
export class CardsModule {}
