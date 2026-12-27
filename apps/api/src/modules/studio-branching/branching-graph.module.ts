import { Module } from "@nestjs/common";

import { BranchingGraphController } from "./branching-graph.controller";
import { branchingGraphRepositoryProvider } from "./branching-graph.repository";
import { BranchingGraphService } from "./branching-graph.service";

@Module({
  controllers: [BranchingGraphController],
  providers: [branchingGraphRepositoryProvider, BranchingGraphService],
})
export class StudioBranchingModule {}
