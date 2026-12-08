import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiResponse,
} from '@nestjs/swagger';
import { DocumentsService } from './documents.service';
import { CreateDocumentDto } from './dto/create-document.dto';
import { UpdateDocumentDto } from './dto/update-document.dto';
import { DeleteDocumentDto } from './dto/delete-document.dto';
import { PaginationQueryDto } from 'src/common/pagination/pagination.dto';
import { ActorId, requireScopeId } from 'src/common/tenant-access';

@ApiBearerAuth()
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Post('create')
  @HttpCode(HttpStatus.CREATED)
  createDocument(@ActorId() actorId: string, @Body() data: CreateDocumentDto) {
    return this.documentsService.createDocument(actorId, data);
  }

  @Get(':id')
  @HttpCode(HttpStatus.OK)
  @ApiQuery({ name: 'projectId', type: String })
  getDocumentById(
    @ActorId() actorId: string,
    @Param('id') id: string,
    @Query('projectId') projectId: string | undefined,
    @Body('projectId') legacyProjectId: string | undefined,
  ) {
    return this.documentsService.getDocumentById(
      actorId,
      id,
      requireScopeId(projectId ?? legacyProjectId, 'projectId'),
    );
  }

  @Get()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Get documents by project ID with pagination' })
  @ApiQuery({ name: 'projectId', type: String })
  @ApiResponse({ status: 200, description: 'Paginated list of documents' })
  getDocumentsByProjectId(
    @ActorId() actorId: string,
    @Query('projectId') projectId: string | undefined,
    @Body('projectId') legacyProjectId: string | undefined,
    @Query() paginationQuery: PaginationQueryDto,
  ) {
    return this.documentsService.getDocumentsByProjectId(
      actorId,
      requireScopeId(projectId ?? legacyProjectId, 'projectId'),
      paginationQuery.cursor,
      paginationQuery.limit,
      paginationQuery.direction,
    );
  }

  @Patch(':id')
  @HttpCode(HttpStatus.OK)
  updateDocument(
    @ActorId() actorId: string,
    @Param('id') id: string,
    @Body() data: UpdateDocumentDto,
  ) {
    return this.documentsService.updateDocument(actorId, id, data);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteDocument(
    @ActorId() actorId: string,
    @Param('id') id: string,
    @Body() data: DeleteDocumentDto,
  ) {
    return this.documentsService.deleteDocument(actorId, id, data.projectId);
  }
}
