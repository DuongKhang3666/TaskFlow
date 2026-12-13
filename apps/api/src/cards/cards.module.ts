import { Module } from '@nestjs/common';
import { CardLinksController } from './card-links.controller';
import { CardLinksService } from './card-links.service';
import { CardSearchController } from './card-search.controller';
import { CardSearchService } from './card-search.service';
import { CardsController } from './cards.controller';
import { CardsService } from './cards.service';

@Module({
  controllers: [CardsController, CardLinksController, CardSearchController],
  providers: [CardsService, CardLinksService, CardSearchService],
})
export class CardsModule {}
